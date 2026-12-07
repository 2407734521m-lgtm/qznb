import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { useSignedUrl } from './media';
import { useIslandActions, useIslandReducedMotion } from './island';
import { createCallActionThrottle, isCurrentCallSession } from './callActionThrottle';
import { CallElapsedTime, createCallIslandActivity, resolveCallIslandTargetRect } from '../components/QianzhiCallIslandActivity';
import { useAuth } from '../auth';
import '../styles-call.css';

export type CallPeerInfo = { id: string; name: string; avatarUrl?: string | null };
export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'in-call';

type CallIslandFlight = {
  from: { left: number; top: number; width: number; height: number };
  to: { left: number; top: number; width: number; height: number };
};

type CallContextValue = {
  phase: CallPhase;
  busy: boolean;
  startCall: (peer: CallPeerInfo, conversationId: number) => void;
};

const CallContext = createContext<CallContextValue>({ phase: 'idle', busy: false, startCall: () => {} });
export function useCall() { return useContext(CallContext); }

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function formatDuration(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

// Outgoing wait copy follows the 45s auto-cancel window in stages, so a long
// ring never sits on one frozen line.
function outgoingStageCopy(waitSeconds: number) {
  if (waitSeconds < 15) return '正在呼叫';
  if (waitSeconds < 30) return '等待对方接听';
  if (waitSeconds < 40) return '暂时还没有回应';
  return '即将结束呼叫';
}

const PHONE_PATH = 'M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a14 14 0 0 1-6-6l2-2Z';

// Phony-style incoming answer pill: drag the center knob toward 接听/拒绝,
// or tap either side. Pointer capture keeps the drag on the knob; releasing
// short of the threshold springs it back to center.
function CallSwipePill({ onAccept, onReject }: { onAccept: () => void; onReject: () => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; max: number } | null>(null);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [lean, setLean] = useState<'accept' | 'reject' | null>(null);

  const settle = useCallback((finalDx: number, max: number) => {
    const threshold = Math.max(48, max * 0.55);
    if (finalDx >= threshold) { onAccept(); return; }
    if (finalDx <= -threshold) { onReject(); return; }
    setDx(0);
    setLean(null);
  }, [onAccept, onReject]);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const track = trackRef.current;
    if (!track) return;
    const max = Math.max(56, track.clientWidth / 2 - 44);
    dragRef.current = { startX: event.clientX - dx, max };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const next = Math.max(-drag.max, Math.min(drag.max, event.clientX - drag.startX));
    setDx(next);
    const threshold = Math.max(48, drag.max * 0.55);
    setLean(next >= threshold ? 'accept' : next <= -threshold ? 'reject' : null);
  };
  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* 捕获已释放 */ }
    settle(dx, drag.max);
  };

  return (
    <div ref={trackRef} className="qz-call-swipe" role="group" aria-label="来电接听：滑动或点按接听与拒绝">
      <button type="button" className={'qz-call-swipe-side is-reject' + (lean === 'reject' ? ' is-armed' : '')} onClick={onReject}>拒绝</button>
      <button type="button" className={'qz-call-swipe-side is-accept' + (lean === 'accept' ? ' is-armed' : '')} onClick={onAccept}>接听</button>
      <button
        type="button"
        className={'qz-call-swipe-knob' + (lean ? ' is-' + lean : '') + (dragging ? ' is-dragging' : '')}
        style={{ transform: 'translate(-50%, -50%) translateX(' + dx + 'px)' }}
        aria-label="滑动接听或拒绝"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PHONE_PATH} /></svg>
      </button>
    </div>
  );
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  // The fullscreen call UI follows the same resolved motion setting as the
  // island (account preference + system), not the system alone.
  const reduceMotion = useIslandReducedMotion();
  const myId = session?.user?.id ?? null;
  const islandApi = useIslandActions();
  const navigate = useNavigate();

  const [phase, setPhase] = useState<CallPhase>('idle');
  const [minimized, setMinimized] = useState(false);
  const [minimizing, setMinimizing] = useState(false);
  const [minimizeFlight, setMinimizeFlight] = useState<CallIslandFlight | null>(null);
  const [peerName, setPeerName] = useState('');
  const [callStartedAt, setCallStartedAt] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(false);
  const [peerAvatarUrl, setPeerAvatarUrl] = useState<string | null>(null);
  const [peerAvatarPath, setPeerAvatarPath] = useState<string | null>(null);
  const [outgoingStartedAt, setOutgoingStartedAt] = useState<number | null>(null);
  const [waitElapsed, setWaitElapsed] = useState(0);
  const [micReady, setMicReady] = useState(false);
  const signedPeerAvatarUrl = useSignedUrl('avatars', peerAvatarPath);
  const displayAvatarUrl = peerAvatarUrl ?? signedPeerAvatarUrl;
  const [remoteAudioRevision, setRemoteAudioRevision] = useState(0);
  const [note, setNote] = useState('');

  const phaseRef = useRef<CallPhase>('idle');
  const myNameRef = useRef('同学');
  // Monotonic session id: every cleanup and every new session bumps it, so a
  // getUserMedia() that resolves after the user already hung up can tell it
  // belongs to a dead session and must release its tracks instead of wiring
  // a microphone and a PeerConnection into the next (or no) call.
  const callEpochRef = useRef(0);
  const endingCallRef = useRef(false);
  // Shared throttle for the four phase-changing actions (see callActionThrottle).
  const callActionThrottleRef = useRef(createCallActionThrottle());
  const callIdRef = useRef<string | null>(null);
  const convIdRef = useRef<number | null>(null);
  const peerIdRef = useRef<string | null>(null);
  const isCallerRef = useRef(false);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const sessionChRef = useRef<RealtimeChannel | null>(null);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const ringTimerRef = useRef<number | null>(null);
  const waitTimerRef = useRef<number | null>(null);
  const noteTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const callCardRef = useRef<HTMLDivElement>(null);
  const callAvatarRingRef = useRef<HTMLDivElement>(null);
  const minimizeTimerRef = useRef<number | null>(null);
  const minimizeFinishedRef = useRef(false);
  const connectedRef = useRef(false);
  const callStartedAtRef = useRef<number | null>(null);
  const speakerEnabledRef = useRef(false);

  const setPhaseBoth = useCallback((p: CallPhase) => { phaseRef.current = p; setPhase(p); }, []);

  const showNote = useCallback((text: string) => {
    setNote(text);
    if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
    noteTimerRef.current = window.setTimeout(() => setNote(''), 4800);
  }, []);

  const stopRing = useCallback(() => {
    if (ringTimerRef.current) { window.clearInterval(ringTimerRef.current); ringTimerRef.current = null; }
    if (waitTimerRef.current) { window.clearTimeout(waitTimerRef.current); waitTimerRef.current = null; }
  }, []);

  const cleanup = useCallback(() => {
    // Bump first: any getUserMedia() still awaiting permission for this session
    // must see a stale epoch when it resolves and release its tracks.
    callEpochRef.current += 1;
    endingCallRef.current = false;
    stopRing();
    if (minimizeTimerRef.current) { window.clearTimeout(minimizeTimerRef.current); minimizeTimerRef.current = null; }
    minimizeFinishedRef.current = false;
    if (pcRef.current) { try { pcRef.current.close(); } catch { /* 已关闭 */ } pcRef.current = null; }
    if (localStreamRef.current) { localStreamRef.current.getTracks().forEach(t => t.stop()); localStreamRef.current = null; }
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    if (sessionChRef.current) { void supabase.removeChannel(sessionChRef.current); sessionChRef.current = null; }
    callIdRef.current = null;
    convIdRef.current = null;
    peerIdRef.current = null;
    isCallerRef.current = false;
    iceQueueRef.current = [];
    connectedRef.current = false;
    callStartedAtRef.current = null;
    setCallStartedAt(null);
    setMuted(false);
    setSpeakerEnabled(false);
    setPeerAvatarUrl(null);
    setPeerAvatarPath(null);
    setOutgoingStartedAt(null);
    setWaitElapsed(0);
    setMicReady(false);
    speakerEnabledRef.current = false;
    try {
      const audioSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (audioSession) audioSession.type = 'auto';
    } catch { /* 不支持音频会话路由时忽略 */ }
    setPeerName('');
    setMinimized(false);
    setMinimizing(false);
    setMinimizeFlight(null);
    setPhaseBoth('idle');
  }, [stopRing, setPhaseBoth]);

  // Wait briefly for the realtime server to accept terminal call events before
  // removing the channel. Previously cleanup() could remove the channel while
  // the fire-and-forget broadcast was still in flight, leaving the other side
  // stuck in a ringing/connecting UI.
  const sendSession = useCallback(async (event: string, payload: Record<string, unknown>) => {
    const channel = sessionChRef.current;
    if (!channel) return false;
    try {
      const result = await Promise.race([
        channel.send({ type: 'broadcast', event, payload }),
        new Promise<'timed out'>(resolve => window.setTimeout(() => resolve('timed out'), 1800)),
      ]);
      return result === 'ok';
    } catch {
      return false;
    }
  }, []);

  const recordCallMessage = useCallback(async () => {
    const startedAt = callStartedAtRef.current;
    if (!isCallerRef.current || !connectedRef.current || !convIdRef.current || !myId || startedAt === null) return;
    const elapsed = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    if (elapsed < 3) return;
    await supabase.from('messages').insert({
      conversation_id: convIdRef.current,
      sender_id: myId,
      body: '语音通话 ' + formatDuration(elapsed),
    });
  }, [myId]);

  const endCall = useCallback(async (notifyEvent: string | null, noteText?: string) => {
    if (phaseRef.current === 'idle' || endingCallRef.current) return;
    const endedCallId = callIdRef.current;
    // Invalidate pending permission prompts immediately; the broadcast below
    // can take up to 1.8s, during which a late accept must not revive the call.
    endingCallRef.current = true;
    callEpochRef.current += 1;
    // Broadcast first; only tear down the session after the peer has had a
    // chance to receive the end/reject/cancel event. The timeout keeps the
    // local hang-up responsive if the network is unavailable.
    if (notifyEvent) await sendSession(notifyEvent, { fromId: myId });
    if (callIdRef.current !== endedCallId) return;
    void recordCallMessage();
    cleanup();
    if (noteText) showNote(noteText);
  }, [cleanup, myId, recordCallMessage, sendSession, showNote]);

  const beep = useCallback((freq: number, dur = 0.14) => {
    try {
      if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.06;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      osc.stop(ctx.currentTime + dur);
    } catch { /* 无音频上下文时静默 */ }
  }, []);

  const startRing = useCallback((incoming: boolean) => {
    if (ringTimerRef.current) window.clearInterval(ringTimerRef.current);
    const tick = () => {
      beep(incoming ? 920 : 720, incoming ? 0.16 : 0.12);
      if (incoming) { try { navigator.vibrate?.(180); } catch { /* 不支持振动 */ } }
    };
    tick();
    ringTimerRef.current = window.setInterval(tick, 1700);
  }, [beep]);

  const flushIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;
    const queued = iceQueueRef.current.splice(0);
    for (const c of queued) { try { await pc.addIceCandidate(c); } catch { /* 忽略失效候选 */ } }
  }, []);

  const setupPeerConnection = useCallback(async (): Promise<RTCPeerConnection | null> => {
    // The Audio Session API can hint the preferred route on supporting browsers.
    // Android Chrome/WebView currently does not expose this API; the UI reports that honestly.
    try {
      const audioSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (audioSession) audioSession.type = speakerEnabledRef.current ? 'playback' : 'play-and-record';
    } catch { /* 设备不支持网页音频路由时保留系统默认输出 */ }
    const epoch = callEpochRef.current;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (epoch !== callEpochRef.current || phaseRef.current === 'idle' || endingCallRef.current) {
      // The user hung up (or the session ended) while the permission prompt was
      // still open: never wire this stream into a PeerConnection. Stop it at
      // once so no microphone stays live after the call is gone.
      stream.getTracks().forEach(t => t.stop());
      return null;
    }
    localStreamRef.current = stream;
    setMicReady(true);
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;
    const sessionId = callIdRef.current;
    stream.getAudioTracks().forEach(t => pc.addTrack(t, stream));
    pc.ontrack = event => {
      if (epoch !== callEpochRef.current || sessionId !== callIdRef.current || endingCallRef.current) return;
      const remoteStream = event.streams[0] ?? null;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
      setRemoteAudioRevision(version => version + 1);
    };
    pc.onicecandidate = event => {
      if (event.candidate && epoch === callEpochRef.current && sessionId === callIdRef.current && !endingCallRef.current) {
        sendSession('ice', { candidate: event.candidate.toJSON(), fromId: myId });
      }
    };
    pc.onconnectionstatechange = () => {
      if (epoch !== callEpochRef.current || sessionId !== callIdRef.current || endingCallRef.current) return;
      if (pc.connectionState === 'connected') {
        connectedRef.current = true;
        if (callStartedAtRef.current === null) {
          const startedAt = Date.now();
          callStartedAtRef.current = startedAt;
          setCallStartedAt(startedAt);
        }
        setPhaseBoth('in-call');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        if (phaseRef.current === 'in-call' || phaseRef.current === 'connecting') {
          void recordCallMessage();
          cleanup();
          showNote('通话已断开');
        }
      }
    };
    return pc;
  }, [cleanup, myId, recordCallMessage, sendSession, setPhaseBoth, showNote]);

  const joinSession = useCallback((callId: string) => {
    const ch = supabase.channel('call-session-' + callId, { config: { broadcast: { self: false } } });
    sessionChRef.current = ch;
    const isCurrentSession = () => isCurrentCallSession(callId, callIdRef.current, endingCallRef.current);
    ch.on('broadcast', { event: 'accept' }, () => {
      if (!isCurrentSession() || !isCallerRef.current || phaseRef.current !== 'outgoing') return;
      stopRing();
      setPhaseBoth('connecting');
      void (async () => {
        try {
          const pc = await setupPeerConnection();
          if (!pc || !isCurrentSession()) return;
          const offer = await pc.createOffer();
          if (!isCurrentSession()) return;
          await pc.setLocalDescription(offer);
          if (!isCurrentSession()) return;
          sendSession('offer', { sdp: offer.sdp, fromId: myId });
        } catch {
          // If the session already ended (user hung up while the permission
          // prompt was open), cleanup ran and there is nothing to end.
          if (isCurrentSession() && phaseRef.current !== 'idle') void endCall('end', '需要麦克风权限才能通话');
        }
      })();
    });
    ch.on('broadcast', { event: 'offer' }, ({ payload }) => {
      if (!isCurrentSession() || isCallerRef.current) return;
      void (async () => {
        try {
          const pc = pcRef.current ?? (await setupPeerConnection());
          if (!pc || !isCurrentSession()) return;
          await pc.setRemoteDescription({ type: 'offer', sdp: String(payload?.sdp ?? '') });
          if (!isCurrentSession()) return;
          await flushIce();
          const answer = await pc.createAnswer();
          if (!isCurrentSession()) return;
          await pc.setLocalDescription(answer);
          if (!isCurrentSession()) return;
          sendSession('answer', { sdp: answer.sdp, fromId: myId });
        } catch { /* 连接建立失败由状态变化兜底 */ }
      })();
    });
    ch.on('broadcast', { event: 'answer' }, ({ payload }) => {
      if (!isCurrentSession()) return;
      void (async () => {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          await pc.setRemoteDescription({ type: 'answer', sdp: String(payload?.sdp ?? '') });
          if (!isCurrentSession()) return;
          await flushIce();
        } catch { /* 同上 */ }
      })();
    });
    ch.on('broadcast', { event: 'ice' }, ({ payload }) => {
      if (!isCurrentSession()) return;
      const candidate = payload?.candidate as RTCIceCandidateInit | undefined;
      if (!candidate) return;
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) { void pc.addIceCandidate(candidate).catch(() => {}); }
      else iceQueueRef.current.push(candidate);
    });
    ch.on('broadcast', { event: 'reject' }, () => {
      if (isCurrentSession() && (phaseRef.current === 'outgoing' || phaseRef.current === 'connecting')) {
        cleanup();
        showNote('对方拒绝了通话');
      }
    });
    ch.on('broadcast', { event: 'cancel' }, () => {
      if (isCurrentSession() && phaseRef.current === 'incoming') { cleanup(); showNote('对方已取消通话'); }
    });
    ch.on('broadcast', { event: 'end' }, () => {
      if (isCurrentSession() && phaseRef.current !== 'idle') {
        void recordCallMessage();
        cleanup();
        showNote('对方已结束通话');
      }
    });
    return new Promise<void>(resolve => { ch.subscribe(status => { if (status === 'SUBSCRIBED') resolve(); }); });
  }, [cleanup, endCall, flushIce, myId, recordCallMessage, setupPeerConnection, setPhaseBoth, showNote, stopRing]);

  // 我的显示名（来电邀请里带给对方）
  useEffect(() => {
    if (!myId) return;
    let alive = true;
    supabase.from('profiles').select('display_name, username').eq('id', myId).maybeSingle()
      .then(({ data }) => {
        if (alive && data) myNameRef.current = data.display_name || data.username || '同学';
      });
    return () => { alive = false; };
  }, [myId]);

  // 来电收件箱
  useEffect(() => {
    if (!myId) return;
    const ch = supabase.channel('call-inbox-' + myId, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'invite' }, ({ payload }) => {
      const callId = String(payload?.callId ?? '');
      if (!callId) return;
      if (phaseRef.current !== 'idle') {
        // 忙线：短暂加入会话回一个拒绝
        const busy = supabase.channel('call-session-' + callId, { config: { broadcast: { self: false } } });
        busy.subscribe(status => {
          if (status === 'SUBSCRIBED') {
            void busy.send({ type: 'broadcast', event: 'reject', payload: { fromId: myId, busy: true } })
              .then(() => { void supabase.removeChannel(busy); });
          }
        });
        return;
      }
      callIdRef.current = callId;
      peerIdRef.current = String(payload?.fromId ?? '');
      convIdRef.current = typeof payload?.conversationId === 'number' ? payload.conversationId : null;
      isCallerRef.current = false;
      callEpochRef.current += 1;
      setPeerName(String(payload?.fromName ?? '同学'));
      setPeerAvatarUrl(null);
      setPeerAvatarPath(null);
      const fromId = String(payload?.fromId ?? '');
      if (fromId) {
        void supabase.from('profiles').select('avatar_path').eq('id', fromId).maybeSingle()
          .then(({ data }) => {
            if (peerIdRef.current === fromId && phaseRef.current === 'incoming') {
              setPeerAvatarPath(data?.avatar_path ?? null);
            }
          });
      }
      setPhaseBoth('incoming');
      startRing(true);
      void joinSession(callId);
    });
    ch.subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [joinSession, myId, setPhaseBoth, startRing]);

  const startCall = useCallback((peer: CallPeerInfo, conversationId: number) => {
    if (!myId || phaseRef.current !== 'idle') return;
    const callId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2);
    callIdRef.current = callId;
    peerIdRef.current = peer.id;
    convIdRef.current = conversationId;
    isCallerRef.current = true;
    callEpochRef.current += 1;
    setPeerName(peer.name);
    setPeerAvatarUrl(peer.avatarUrl ?? null);
    setPeerAvatarPath(null);
    setOutgoingStartedAt(Date.now());
    setWaitElapsed(0);
    setPhaseBoth('outgoing');
    startRing(false);
    void (async () => {
      await joinSession(callId);
      const inbox = supabase.channel('call-inbox-' + peer.id, { config: { broadcast: { self: false } } });
      await new Promise<void>(resolve => { inbox.subscribe(status => { if (status === 'SUBSCRIBED') resolve(); }); });
      await inbox.send({ type: 'broadcast', event: 'invite', payload: { callId, fromId: myId, fromName: myNameRef.current, conversationId } });
      void supabase.removeChannel(inbox);
    })();
    if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
    waitTimerRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'outgoing') void endCall('cancel', '对方暂时没有接听');
    }, 45000);
  }, [endCall, joinSession, myId, setPhaseBoth, startRing]);

  const acceptCall = useCallback(() => {
    if (phaseRef.current !== 'incoming' || endingCallRef.current) return;
    // A fast double-tap must not fire twice: the second tap would land after
    // the phase already changed to 'connecting'.
    if (!callActionThrottleRef.current.tryRun()) return;
    const acceptedCallId = callIdRef.current;
    stopRing();
    setPhaseBoth('connecting');
    sendSession('accept', { fromId: myId });
    void setupPeerConnection()
      .then(pc => { if (pc === null && callIdRef.current === acceptedCallId && !endingCallRef.current && phaseRef.current !== 'idle') void endCall('end', '需要麦克风权限才能通话'); })
      .catch(() => { if (callIdRef.current === acceptedCallId && !endingCallRef.current && phaseRef.current !== 'idle') void endCall('end', '需要麦克风权限才能通话'); });
  }, [endCall, myId, sendSession, setPhaseBoth, setupPeerConnection, stopRing]);

  const rejectCall = useCallback(() => {
    if (!callActionThrottleRef.current.tryRun()) return;
    void endCall('reject', '已拒绝通话');
  }, [endCall]);
  const cancelCall = useCallback(() => {
    if (!callActionThrottleRef.current.tryRun()) return;
    void endCall('cancel', '已取消通话');
  }, [endCall]);
  const hangUp = useCallback(() => {
    if (!callActionThrottleRef.current.tryRun()) return;
    void endCall('end', '已结束通话');
  }, [endCall]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach(t => { t.enabled = !next; });
    setMuted(next);
  }, [muted]);

  const toggleSpeaker = useCallback(() => {
    const audioSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (!audioSession) {
      showNote('当前浏览器暂不支持网页切换扬声器，请使用设备的音频输出设置');
      return;
    }
    const next = !speakerEnabledRef.current;
    try {
      // `playback` requests the normal media output route; `play-and-record`
      // returns to the platform's communication route where supported.
      audioSession.type = next ? 'playback' : 'play-and-record';
      speakerEnabledRef.current = next;
      setSpeakerEnabled(next);
    } catch {
      showNote('设备未允许切换扬声器，请检查系统音频设置');
    }
  }, [showNote]);

  // Read only the already-received peer audio while the full call screen is visible.
  // Playback remains on the existing audio element; the analyser is not connected to output.
  // DOM/CSS variables are updated at a modest rate to avoid React renders on every audio frame.
  useEffect(() => {
    const ring = callAvatarRingRef.current;
    const remoteSource = remoteAudioRef.current?.srcObject;
    const stream = remoteSource && typeof (remoteSource as MediaStream).getAudioTracks === 'function'
      ? remoteSource as MediaStream
      : null;
    if (
      phase !== 'in-call' || minimized || minimizing || reduceMotion ||
      !ring || !stream || typeof window === 'undefined'
    ) {
      ring?.classList.remove('is-voice-active');
      ring?.style.removeProperty('--qz-call-voice-scale');
      ring?.style.removeProperty('--qz-call-voice-opacity');
      ring?.style.removeProperty('--qz-call-voice-level');
      return;
    }

    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let frame = 0;
    let lastSampleAt = 0;
    let smoothedLevel = 0;

    try {
      const AudioContextConstructor = window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) return;

      const context = audioCtxRef.current && audioCtxRef.current.state !== 'closed'
        ? audioCtxRef.current
        : new AudioContextConstructor();
      audioCtxRef.current = context;
      if (context.state === 'suspended') void context.resume().catch(() => undefined);

      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const sampleVoice = (timestamp: number) => {
        frame = window.requestAnimationFrame(sampleVoice);
        if (timestamp - lastSampleAt < 72) return;
        lastSampleAt = timestamp;

        analyser!.getByteTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const centered = (samples[i] - 128) / 128;
          sum += centered * centered;
        }
        const rms = Math.sqrt(sum / samples.length);
        const level = Math.max(0, Math.min(1, (rms - 0.018) / 0.14));
        smoothedLevel = smoothedLevel * 0.58 + level * 0.42;

        ring.style.setProperty('--qz-call-voice-level', smoothedLevel.toFixed(3));
        ring.style.setProperty('--qz-call-voice-scale', (1 + smoothedLevel * 0.17).toFixed(3));
        ring.style.setProperty('--qz-call-voice-opacity', (0.12 + smoothedLevel * 0.66).toFixed(3));
        ring.classList.toggle('is-voice-active', rms > 0.032 && smoothedLevel > 0.06);
      };

      frame = window.requestAnimationFrame(sampleVoice);
    } catch {
      // Audio analysis is decorative only. Unsupported browsers keep the normal call UI.
      ring.classList.remove('is-voice-active');
      ring.style.removeProperty('--qz-call-voice-scale');
      ring.style.removeProperty('--qz-call-voice-opacity');
      ring.style.removeProperty('--qz-call-voice-level');
    }

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      try { source?.disconnect(); } catch { /* The call may already be closing. */ }
      try { analyser?.disconnect(); } catch { /* The analyser may already be detached. */ }
      ring.classList.remove('is-voice-active');
      ring.style.removeProperty('--qz-call-voice-scale');
      ring.style.removeProperty('--qz-call-voice-opacity');
      ring.style.removeProperty('--qz-call-voice-level');
    };
  }, [phase, minimized, minimizing, reduceMotion, remoteAudioRevision]);

  const restoreCall = useCallback(() => {
    setMinimizing(false);
    setMinimizeFlight(null);
    setMinimized(false);
    islandApi.collapse();
  }, [islandApi]);

  // Tapping the minimized call pill expands the island in place so the
  // hang-up action is visible right there — it never jumps back to the
  // fullscreen call UI. "返回通话" in the expanded island still restores it.
  const expandCallIsland = useCallback(() => {
    islandApi.expand('qz-call-session');
  }, [islandApi]);

  // Finishing the minimize flight unmounts the fullscreen overlay. The flight's
  // onAnimationComplete is the only trigger today, and framer-motion never fires
  // it when the flight mounts with initial={false}: it jumps straight to the end
  // values, so no animation runs at all. The transparent overlay then stays
  // mounted forever and swallows every tap on the island pill. So the finish
  // step runs exactly once, from whichever fires first: the animation callback
  // or a 900ms fallback timer started with the flight.
  const finishMinimize = useCallback(() => {
    if (minimizeFinishedRef.current) return;
    minimizeFinishedRef.current = true;
    if (minimizeTimerRef.current) { window.clearTimeout(minimizeTimerRef.current); minimizeTimerRef.current = null; }
    window.dispatchEvent(new Event('qz-call-island-arrived'));
    setMinimized(true);
    setMinimizing(false);
    setMinimizeFlight(null);
  }, []);

  const minimizeCall = useCallback(() => {
    if (minimized || minimizing) return;

    const cardRect = callCardRef.current?.getBoundingClientRect();
    const islandRoot = document.querySelector<HTMLElement>('.qz-island-call-anchor');
    const islandHost = islandRoot?.closest<HTMLElement>('.qz-island-host') ?? null;
    const pill = islandRoot?.querySelector<HTMLElement>('[data-islandcn-hit="pill"]') ?? null;
    const pillRect = pill?.getBoundingClientRect() ?? null;

    let destination: { left: number; top: number; width: number; height: number } | null = null;
    if (islandRoot && islandHost) {
      // The pill's DOM rect is translated off-screen while docked. Preserve its measured
      // width, but resolve the landing Y from saved capsule geometry so calls still fly
      // into the visible island position when the user previously hid it.
      const hostStyle = getComputedStyle(islandHost);
      const islandStyle = getComputedStyle(islandRoot);
      const cssNumber = (value: string, fallback: number) => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : fallback;
      };
      const height = cssNumber(hostStyle.getPropertyValue('--qz-island-shape-height'), 31.5);
      const top = cssNumber(hostStyle.getPropertyValue('--qz-island-shape-top'), 12.5);
      const offsetX = cssNumber(hostStyle.getPropertyValue('--qz-island-offset-x'), 0);
      const offsetY = cssNumber(hostStyle.getPropertyValue('--qz-island-offset-y'), 0);
      const anchorTop = cssNumber(islandStyle.top, 18);
      const width = cssNumber(hostStyle.getPropertyValue('--qz-island-capsule-width'), 104);
      const docked = islandHost.classList.contains('is-docked');
      destination = resolveCallIslandTargetRect({
        presentation: islandRoot.dataset.presentation,
        docked,
        pillRect: pillRect ? { left: pillRect.left, top: pillRect.top, width: pillRect.width, height: pillRect.height } : null,
        viewportWidth: window.innerWidth,
        anchorTop,
        shapeTop: top,
        shapeHeight: height,
        configuredWidth: width,
        offsetX,
        offsetY,
      });
      if (docked) window.dispatchEvent(new Event('qznb-island-restore'));
    }

    // Keep the WebRTC session, microphone tracks and elapsed-time clock untouched.
    islandApi.collapse();
    if (reduceMotion || !cardRect || !destination || cardRect.width <= 0 || cardRect.height <= 0) {
      setMinimized(true);
      setMinimizing(false);
      setMinimizeFlight(null);
      return;
    }

    minimizeFinishedRef.current = false;
    setMinimizeFlight({
      from: { left: cardRect.left, top: cardRect.top, width: cardRect.width, height: cardRect.height },
      to: destination,
    });
    setMinimizing(true);
    if (minimizeTimerRef.current) window.clearTimeout(minimizeTimerRef.current);
    minimizeTimerRef.current = window.setTimeout(finishMinimize, 900);
  }, [islandApi, minimized, minimizing, reduceMotion, finishMinimize]);

  // Island quick reply (batch 4): same destinations as the fullscreen
  // card — incoming declines then opens the conversation, outgoing keeps
  // ringing from the island while the user types.
  const islandMessageInstead = useCallback(() => {
    const cid = convIdRef.current;
    if (phaseRef.current === 'incoming') rejectCall();
    else minimizeCall();
    if (cid) navigate('/chat/' + cid);
  }, [minimizeCall, navigate, rejectCall]);

  // Mirror the existing WebRTC lifecycle into the shared Qianzhi Island activity stack.
  // Calls outrank messages and uploads; the underlying call/session implementation is unchanged.
  useEffect(() => {
    if (phase === 'idle') {
      islandApi.end('qz-call-session');
      return;
    }
    islandApi.start(createCallIslandActivity({
      phase,
      peerName,
      startedAt: callStartedAt,
      muted,
      speakerEnabled,
      onAccept: acceptCall,
      onReject: rejectCall,
      onCancel: cancelCall,
      onHangUp: hangUp,
      onToggleMute: toggleMute,
      onToggleSpeaker: toggleSpeaker,
      onRestore: restoreCall,
      onMessageInstead: islandMessageInstead,
      onExpand: expandCallIsland,
      onCollapse: () => islandApi.collapse(),
    }));
  }, [phase, peerName, callStartedAt, muted, speakerEnabled, islandApi, acceptCall, rejectCall, cancelCall, hangUp, toggleMute, toggleSpeaker, restoreCall, islandMessageInstead, expandCallIsland]);

  useEffect(() => () => islandApi.end('qz-call-session'), [islandApi]);

  // Never leave a pending minimize timer behind on unmount.
  useEffect(() => () => {
    if (minimizeTimerRef.current) window.clearTimeout(minimizeTimerRef.current);
  }, []);

  // Signing out during a call must release the microphone and remove its live activity.
  useEffect(() => {
    if (!myId && phaseRef.current !== 'idle') cleanup();
  }, [myId, cleanup]);

  // Outgoing wait clock drives the staged copy and the 已等待 timer.
  useEffect(() => {
    if (phase !== 'outgoing' || outgoingStartedAt === null) return;
    const tick = () => setWaitElapsed(Math.max(0, Math.floor((Date.now() - outgoingStartedAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [phase, outgoingStartedAt]);

  const initial = (peerName.trim().charAt(0) || '友').toUpperCase();
  const speakerRoutingSupported = typeof navigator !== 'undefined' &&
    Boolean((navigator as Navigator & { audioSession?: { type: string } }).audioSession);
  const callStatus = phase === 'incoming'
    ? '邀请你语音通话'
    : phase === 'outgoing'
      ? outgoingStageCopy(waitElapsed)
      : phase === 'connecting'
        ? '正在连接'
        : '通话中';

  // Phony's Message shortcut: outgoing keeps ringing from the island while
  // the user types; incoming declines first, then opens the conversation.
  const messageInstead = useCallback(() => {
    const cid = convIdRef.current;
    minimizeCall();
    if (cid) navigate('/chat/' + cid);
  }, [minimizeCall, navigate]);
  const rejectAndMessage = useCallback(() => {
    const cid = convIdRef.current;
    rejectCall();
    if (cid) navigate('/chat/' + cid);
  }, [navigate, rejectCall]);

  const callCardContent = (
    <div className={'qz-call-fullscreen' + (displayAvatarUrl ? ' has-backdrop' : ' is-light')}>
      {displayAvatarUrl && (
        <>
          <div
            className="qz-call-backdrop"
            aria-hidden="true"
            style={{ backgroundImage: 'url("' + displayAvatarUrl + '")' }}
          />
          <div className="qz-call-scrim" aria-hidden="true" />
        </>
      )}
      <header className="qz-call-topbar">
        <span className="qz-call-topbar-label">语音通话</span>
        <button
          type="button"
          className="call-minimize"
          aria-label="最小化通话窗口到灵动岛"
          title="最小化到灵动岛"
          onClick={minimizeCall}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
      </header>

      <main className="qz-call-stage">
        <div ref={callAvatarRingRef} className={'qz-call-avatar-ring' + (phase === 'incoming' || phase === 'outgoing' ? ' is-ringing' : '')}>
          {(phase === 'incoming' || phase === 'outgoing') && !reduceMotion && (
            <>
              <span className="qz-call-ripple" aria-hidden="true" />
              <span className="qz-call-ripple is-late" aria-hidden="true" />
            </>
          )}
          <div className="call-avatar" aria-hidden="true">
            {displayAvatarUrl
              ? <img className="call-avatar-img" src={displayAvatarUrl} alt="" />
              : initial}
          </div>
        </div>
        <div className="qz-call-kicker" aria-live="polite">{callStatus}</div>
        <div className="call-name">{peerName || '同学'}</div>
        <div className="call-status" aria-live="polite">
          {phase === 'in-call'
            ? <span className="call-timer"><CallElapsedTime startedAt={callStartedAt} /></span>
            : phase === 'incoming'
              ? '语音通话 · 私信'
              : phase === 'outgoing'
                ? '已等待 ' + formatDuration(waitElapsed) + (waitElapsed >= 30 ? ' · 对方可能不方便' : '')
                : micReady
                  ? '正在建立语音连接'
                  : '正在连接麦克风…'}
        </div>
      </main>

      {phase === 'incoming' && (
        <div className="qz-call-bottom">
          <button type="button" className="qz-call-message-pill" onClick={rejectAndMessage}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z" /></svg>
            <span>回消息</span>
          </button>
          <CallSwipePill onAccept={acceptCall} onReject={rejectCall} />
        </div>
      )}

      {phase === 'outgoing' && (
        <div className="qz-call-bottom">
          <button type="button" className="qz-call-message-pill" onClick={messageInstead}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z" /></svg>
            <span>改用消息联系</span>
          </button>
          <button type="button" className="qz-call-cancel-pill" onClick={cancelCall} aria-label="取消呼叫">
            <span className="qz-call-cancel-knob" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d={PHONE_PATH} /></svg>
            </span>
            <span>取消呼叫</span>
          </button>
        </div>
      )}

      {(phase === 'connecting' || phase === 'in-call') && (
        <div className="qz-call-bottom">
          <div className="qz-call-pillbar">
            {phase === 'connecting' && !micReady ? (
              <span className="qz-call-pillbar-wait">正在连接麦克风…</span>
            ) : (
              <>
                {speakerRoutingSupported && (
                  <button
                    type="button"
                    className={'qz-call-control' + (speakerEnabled ? ' is-active' : '')}
                    onClick={toggleSpeaker}
                    aria-label="切换扬声器"
                    aria-pressed={speakerEnabled}
                    title="扬声器"
                  >
                    <span className="qz-call-control-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4Z" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" /></svg>
                    </span>
                    <span>扬声器</span>
                  </button>
                )}
                <button
                  type="button"
                  className={'qz-call-control' + (muted ? ' is-active' : '')}
                  onClick={toggleMute}
                  aria-label={muted ? '取消静音' : '静音'}
                  aria-pressed={muted}
                >
                  <span className="qz-call-control-icon" aria-hidden="true">
                    {muted
                      ? <svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 5.1 2.1M15 9v2a3 3 0 0 1-.3 1.3M6 11v1a6 6 0 0 0 10.2 4.2M12 19v3M8 22h8M3 3l18 18" /></svg>
                      : <svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" /></svg>}
                  </span>
                  <span>{muted ? '取消静音' : '静音'}</span>
                </button>
              </>
            )}
            <button type="button" className="qz-call-control qz-call-control-hangup" onClick={hangUp} aria-label="挂断">
              <span className="qz-call-control-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d={PHONE_PATH} /></svg>
              </span>
              <span>挂断</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const callContextValue = useMemo(() => ({ phase, busy: phase !== 'idle', startCall }), [phase, startCall]);

  return (
    <CallContext.Provider value={callContextValue}>
      {children}
      <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: 'none' }} />
      {note && phase === 'idle' && <div className="call-note" role="status" aria-live="polite"><span aria-hidden="true">☎</span><span>{note}</span></div>}
      <AnimatePresence>
        {phase !== 'idle' && !minimized && (
          <>
            <motion.div key="call-overlay" className={`call-overlay${minimizing ? ' is-minimizing' : ''}`} role="dialog" aria-modal="true" aria-label="语音通话"
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: minimizing ? 0 : 1 }} exit={{ opacity: 0 }}
              transition={reduceMotion
                ? { duration: 0.01 }
                : minimizing
                  ? { opacity: { duration: 0.32, delay: 0.04, ease: [0.32, 0, 0.2, 1] } }
                  : { opacity: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } }}>
              {!minimizing && (
                <motion.div ref={callCardRef} className="call-card"
                  initial={reduceMotion ? false : { opacity: 0, y: 14, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
                  transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 340, damping: 30, mass: 0.78 }}>
                  {callCardContent}
                </motion.div>
              )}
            </motion.div>
            {minimizing && minimizeFlight && typeof document !== 'undefined' && createPortal(
              <motion.div
                key="call-card-flight"
                className="call-card qz-call-card-flight"
                aria-hidden="true"
                initial={{ x: 0, y: 0, scaleX: 1, scaleY: 1, borderRadius: 0, opacity: 1 }}
                animate={{
                  x: minimizeFlight.to.left - minimizeFlight.from.left,
                  y: minimizeFlight.to.top - minimizeFlight.from.top,
                  scaleX: minimizeFlight.to.width / minimizeFlight.from.width,
                  scaleY: minimizeFlight.to.height / minimizeFlight.from.height,
                  borderRadius: 999,
                  opacity: 0,
                }}
                transition={{
                  // One near-critically-damped spring drives position, size and corner shape.
                  // It preserves a continuous trajectory instead of easing every axis to a hard stop.
                  type: 'spring',
                  stiffness: 270,
                  damping: 28,
                  mass: 0.9,
                  opacity: {
                    type: 'tween',
                    duration: 0.16,
                    delay: 0.42,
                    ease: [0.32, 0, 0.2, 1],
                  },
                }}
                style={{
                  position: 'fixed',
                  left: minimizeFlight.from.left,
                  top: minimizeFlight.from.top,
                  width: minimizeFlight.from.width,
                  height: minimizeFlight.from.height,
                  margin: 0,
                  boxSizing: 'border-box',
                  overflow: 'hidden',
                  zIndex: 4000,
                  transformOrigin: 'top left',
                  willChange: 'transform, opacity',
                  pointerEvents: 'none',
                }}
                onAnimationComplete={finishMinimize}>
                <motion.div
                  className="qz-call-card-flight-content"
                  initial={false}
                  animate={{ opacity: 0, scale: 0.96, y: -3 }}
                  transition={{
                    opacity: { duration: 0.18, delay: 0.14, ease: [0.32, 0, 0.2, 1] },
                    scale: { type: 'spring', stiffness: 320, damping: 30, mass: 0.8 },
                    y: { type: 'spring', stiffness: 320, damping: 30, mass: 0.8 },
                  }}>
                  {callCardContent}
                </motion.div>
              </motion.div>,
              document.body,
            )}
          </>
        )}
      </AnimatePresence>
    </CallContext.Provider>
  );
}
