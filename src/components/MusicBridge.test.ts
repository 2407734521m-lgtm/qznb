import { describe, expect, it } from 'vitest';
import { MUSIC_PAUSE_HIDE_DELAY_MS, MUSIC_QUEUE_END_GRACE_MS, isEndedTrackPush, isMusicTrackFinished, isSameMusicTrack, musicTrackIdentity, shouldShowMiniPlayer } from './MusicBridge';

const track = (overrides = {}) => ({
  title: 'Hello',
  artist: 'A',
  coverUrl: 'https://example.com/y.jpg',
  isPlaying: true,
  currentTime: 12,
  duration: 200,
  canPrevious: true,
  canNext: true,
  canToggle: true,
  volume: 0.8,
  isMuted: false,
  lyricLine: null,
  ...overrides,
});

describe('music session inactivity timeout', () => {
  it('waits eight seconds after playback pauses before clearing the music session', () => {
    expect(MUSIC_PAUSE_HIDE_DELAY_MS).toBe(8000);
  });

  it('keeps the queue-end grace at its own eight seconds, split from the pause hide', () => {
    expect(MUSIC_QUEUE_END_GRACE_MS).toBe(8000);
  });
});

describe('isSameMusicTrack', () => {
  it('treats identical tracks and two nulls as the same', () => {
    expect(isSameMusicTrack(track(), track())).toBe(true);
    expect(isSameMusicTrack(null, null)).toBe(true);
  });

  it('notices a song, state or second change', () => {
    expect(isSameMusicTrack(track(), track({ title: 'Other' }))).toBe(false);
    expect(isSameMusicTrack(track(), track({ isPlaying: false }))).toBe(false);
    expect(isSameMusicTrack(track(), track({ currentTime: 13 }))).toBe(false);
    expect(isSameMusicTrack(track(), track({ coverUrl: null }))).toBe(false);
    expect(isSameMusicTrack(null, track())).toBe(false);
    expect(isSameMusicTrack(track(), null)).toBe(false);
  });

  it('notices a lyric line change', () => {
    expect(isSameMusicTrack(track(), track({ lyricLine: '这一句歌词' }))).toBe(false);
    expect(isSameMusicTrack(track({ lyricLine: '这一句歌词' }), track({ lyricLine: '这一句歌词' }))).toBe(true);
  });

  it('notices a volume or mute change, and treats an unreported volume as unknown', () => {
    expect(isSameMusicTrack(track(), track({ volume: 0.5 }))).toBe(false);
    expect(isSameMusicTrack(track(), track({ isMuted: true }))).toBe(false);
    expect(isSameMusicTrack(track({ volume: null }), track({ volume: null }))).toBe(true);
    expect(isSameMusicTrack(track({ volume: null }), track())).toBe(false);
  });
});


describe('musicTrackIdentity', () => {
  it('changes when the song, artist or cover changes, but not on a progress tick', () => {
    const first = musicTrackIdentity(track());
    expect(first).not.toBeNull();
    expect(musicTrackIdentity(track({ currentTime: 13 }))).toBe(first);
    expect(musicTrackIdentity(track({ isPlaying: false }))).toBe(first);
    expect(musicTrackIdentity(track({ title: 'Other' }))).not.toBe(first);
    expect(musicTrackIdentity(track({ artist: 'B' }))).not.toBe(first);
    expect(musicTrackIdentity(track({ coverUrl: null }))).not.toBe(first);
    expect(musicTrackIdentity(null)).toBeNull();
  });
});

describe('isMusicTrackFinished', () => {
  it('treats the same song paused at its full length as finished', () => {
    expect(isMusicTrackFinished(track(), track({ isPlaying: false, currentTime: 200 }))).toBe(true);
    expect(isMusicTrackFinished(track(), track({ isPlaying: false, currentTime: 199 }))).toBe(true);
  });

  it('does not end the session on a pause mid-track, a resume, or a new song', () => {
    expect(isMusicTrackFinished(track(), track({ isPlaying: false, currentTime: 100 }))).toBe(false);
    expect(isMusicTrackFinished(track(), track({ isPlaying: true, currentTime: 200 }))).toBe(false);
    expect(isMusicTrackFinished(track(), track({ title: 'Other', isPlaying: false, currentTime: 200 }))).toBe(false);
  });

  it('needs a previous track and a known length', () => {
    expect(isMusicTrackFinished(null, track({ isPlaying: false, currentTime: 200 }))).toBe(false);
    expect(isMusicTrackFinished(track({ duration: 0 }), track({ duration: 0, isPlaying: false, currentTime: 0 }))).toBe(false);
  });
});

describe('shouldShowMiniPlayer', () => {
  it('shows above the Dock outside the music page while a track is live', () => {
    expect(shouldShowMiniPlayer(track(), false, false)).toBe(true);
  });

  it('hides with no track, on the music page, or while the fullscreen player is open', () => {
    expect(shouldShowMiniPlayer(null, false, false)).toBe(false);
    expect(shouldShowMiniPlayer(track(), true, false)).toBe(false);
    expect(shouldShowMiniPlayer(track(), false, true)).toBe(false);
  });
});

describe('isEndedTrackPush', () => {
  const ended = musicTrackIdentity(track());

  it('swallows the same song still pushed finished after its grace elapsed', () => {
    expect(isEndedTrackPush(track({ isPlaying: false, currentTime: 200 }), ended)).toBe(true);
  });

  it('lets a live change to the song through', () => {
    expect(isEndedTrackPush(track(), ended)).toBe(false);
    expect(isEndedTrackPush(track({ isPlaying: false, currentTime: 100 }), ended)).toBe(false);
    expect(isEndedTrackPush(track({ title: 'Other', isPlaying: false, currentTime: 200 }), ended)).toBe(false);
    expect(isEndedTrackPush(track({ isPlaying: false, currentTime: 200 }), null)).toBe(false);
  });
});
