import { describe, expect, it } from 'vitest';
import { miguMrcToTtml, parseMiguLyrics, parseMiguMrc } from '@/services/onlineMusic/migu/miguLyrics';

// test/unit/onlineMusic/miguLyrics.test.ts
// The mg sample mirrors the decrypted probe shape: [lineStart,lineDur] then
// word(start,dur) runs, each word starting where the previous ended.

const MG_SAMPLE = [
    '[27566,2095]故(27566,299)事(27865,199)的(28064,200)小(28264,198)黄(28462,199)花(28661,1000)',
    '[30450,2900]从(30450,300)出(30750,250)生(31000,250)那(31250,250)年(31500,250)就(31750,250)飘(32000,1350)着(33350,0)',
].join('\n');

describe('Migu MRC parsing', () => {
    it('parses line heads and word start/duration runs', () => {
        const lines = parseMiguMrc(MG_SAMPLE);
        expect(lines).toHaveLength(2);
        expect(lines[0].startMs).toBe(27566);
        expect(lines[0].words.map(word => word.text).join('')).toBe('故事的小黄花');
        expect(lines[0].words[0]).toEqual({ text: '故', startMs: 27566, endMs: 27865 });
        expect(lines[0].words[1].startMs).toBe(lines[0].words[0].endMs);
        expect(lines[0].endMs).toBe(29661);
    });

    it('skips [0,0] credit lines from real MRC payloads', () => {
        const lines = parseMiguMrc('[ti:晴天 （Live）]\r\n[0,0]歌(0,0)曲(0,0)名 (0,0)晴(0,0)天(0,0)\r\n' + MG_SAMPLE);
        expect(lines).toHaveLength(2);
        expect(lines[0].words.map(word => word.text).join('')).toBe('故事的小黄花');
    });

    it('ignores lines without the mg head', () => {
        expect(parseMiguMrc('[00:01.00]plain lrc\nnot a lyric')).toEqual([]);
        expect(parseMiguMrc('')).toEqual([]);
    });

    it('builds word-timed TTML with escaped text', () => {
        const ttml = miguMrcToTtml(parseMiguMrc('[1000,1000]a<b(1000,500)&(1500,500)'));
        expect(ttml).toContain('itunes:timing="Word"');
        expect(ttml).toContain('<span begin="00:01.000" end="00:01.500">a&lt;b</span>');
        expect(ttml).toContain('<span begin="00:01.500" end="00:02.000">&amp;</span>');
    });
});

describe('Migu lyrics result', () => {
    it('prefers MRC word timing and keeps the TTML as wordByWordText', () => {
        const result = parseMiguLyrics({ lrc: '[00:27.56]故事的小黄花', mrc: MG_SAMPLE });
        expect(result.lyrics?.lines.length).toBeGreaterThan(0);
        const line = result.lyrics?.lines.find(entry => entry.fullText.includes('故事的小黄花'));
        expect(line).toBeDefined();
        expect(result.wordByWordText).toContain('<tt ');
        expect(result.mainText).toContain('故事的小黄花');
        const words = line?.words ?? [];
        expect(words.length).toBeGreaterThan(1);
        expect(words[0].startTime).toBeCloseTo(27.566, 2);
    });

    it('falls back to LRC with translation when MRC is missing or unusable', () => {
        const result = parseMiguLyrics({
            lrc: '[00:01.00]hello\n[00:03.00]world',
            trc: '[00:01.00]你好\n[00:03.00]世界',
            mrc: 'not-mg',
        });
        expect(result.lyrics?.lines).toHaveLength(2);
        expect(result.wordByWordText).toBeUndefined();
        expect(result.translationText).toContain('你好');
    });

    it('returns no lyrics for empty payloads', () => {
        const result = parseMiguLyrics({});
        expect(result.lyrics).toBeNull();
        expect(result.isPureMusic).toBe(false);
    });
});
