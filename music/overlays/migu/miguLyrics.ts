import type { ProviderLyricsResult } from '../../../types/onlineMusic';
import { parseLyricsByFormat } from '../../../utils/lyrics/parserCore';
import { isPureMusicLyricText } from '../../../utils/lyrics/pureMusic';

// src/services/onlineMusic/migu/miguLyrics.ts
// Migu's MRC "mg" format is word-timed: each line opens with [startMs,durMs]
// and continues as word(startMs,durMs) runs. It is converted to TTML and read
// by Folia's shared TTML parser; plain LRC (with optional trc translation) is
// the fallback when a song has no MRC.

export interface MiguMrcWord { text: string; startMs: number; endMs: number }
export interface MiguMrcLine { startMs: number; endMs: number; words: MiguMrcWord[] }

export const parseMiguMrc = (mg: string): MiguMrcLine[] => {
    const lines: MiguMrcLine[] = [];
    for (const rawLine of String(mg || '').split(/\r?\n/)) {
        const head = /^\[(\d+),(\d+)\](.*)$/.exec(rawLine.trim());
        if (!head) continue;
        const lineStart = Number(head[1]);
        const lineEnd = lineStart + Number(head[2]);
        const words: MiguMrcWord[] = [];
        const wordPattern = /([^(]*)\((\d+),(\d+)\)/g;
        let match: RegExpExecArray | null;
        while ((match = wordPattern.exec(head[3])) !== null) {
            const startMs = Number(match[2]);
            words.push({ text: match[1], startMs, endMs: startMs + Number(match[3]) });
        }
        // Credit lines ride along as [0,0] heads with (0,0) words; they are
        // metadata, not timed lyrics.
        if (!words.length || lineEnd <= 0) continue;
        lines.push({
            startMs: Math.min(lineStart, words[0].startMs),
            endMs: Math.max(lineEnd, words[words.length - 1].endMs),
            words,
        });
    }
    return lines;
};

const escapeXml = (text: string): string => text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const ttmlTime = (ms: number): string => {
    const total = Math.max(0, Math.round(ms));
    const millis = String(total % 1000).padStart(3, '0');
    const seconds = Math.floor(total / 1000) % 60;
    const minutes = Math.floor(total / 60000) % 60;
    const hours = Math.floor(total / 3600000);
    const ss = String(seconds).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');
    return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}.${millis}` : `${mm}:${ss}.${millis}`;
};

export const miguMrcToTtml = (lines: MiguMrcLine[]): string => {
    const bodyEnd = lines.length ? ttmlTime(lines[lines.length - 1].endMs) : '00:00.000';
    const paragraphs = lines.map((line, index) => {
        const spans = line.words
            .map(word => `<span begin="${ttmlTime(word.startMs)}" end="${ttmlTime(word.endMs)}">${escapeXml(word.text)}</span>`)
            .join('');
        return `<p begin="${ttmlTime(line.startMs)}" end="${ttmlTime(line.endMs)}" itunes:key="L${index + 1}" ttm:agent="v1">${spans}</p>`;
    }).join('');
    return [
        '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word">',
        '<head><metadata><ttm:agent type="person" xml:id="v1"><ttm:name>Migu</ttm:name></ttm:agent></metadata></head>',
        `<body dur="${bodyEnd}"><div>${paragraphs}</div></body>`,
        '</tt>',
    ].join('');
};

export interface MiguLyricsPayload { lrc?: string; trc?: string; mrc?: string }

export function parseMiguLyrics({ lrc = '', trc = '', mrc = '' }: MiguLyricsPayload): ProviderLyricsResult {
    const mrcLines = mrc ? parseMiguMrc(mrc) : [];
    if (mrcLines.length) {
        const ttml = miguMrcToTtml(mrcLines);
        const lyrics = parseLyricsByFormat('ttml', ttml, trc);
        if (lyrics.lines.length) {
            const mainText = lrc || mrcLines.map(line => line.words.map(word => word.text).join('')).join('\n');
            return {
                lyrics,
                mainText,
                wordByWordText: ttml,
                translationText: trc || null,
                isPureMusic: isPureMusicLyricText(mainText),
            };
        }
    }
    const lyrics = parseLyricsByFormat('lrc', lrc, trc);
    return {
        lyrics: lyrics.lines.length ? lyrics : null,
        mainText: lrc,
        translationText: trc || null,
        isPureMusic: isPureMusicLyricText(lrc),
    };
}
