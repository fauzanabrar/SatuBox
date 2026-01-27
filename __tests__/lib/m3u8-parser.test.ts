import {
  isM3u8File,
  parseM3u8Content,
  resolveSegmentUrl,
} from "@/lib/m3u8/parser";

describe("M3U8 Parser", () => {
  describe("isM3u8File", () => {
    it("should detect .m3u8 file extension", () => {
      expect(isM3u8File("video.m3u8")).toBe(true);
      expect(isM3u8File("VIDEO.M3U8")).toBe(true);
      expect(isM3u8File("stream.M3U8")).toBe(true);
    });

    it("should detect m3u8 MIME type", () => {
      expect(isM3u8File("file.txt", "application/vnd.apple.mpegurl")).toBe(
        true,
      );
      expect(isM3u8File("file.txt", "application/x-mpegurl")).toBe(true);
      expect(isM3u8File("file.txt", "video/m3u")).toBe(true);
    });

    it("should return false for non-m3u8 files", () => {
      expect(isM3u8File("video.mp4")).toBe(false);
      expect(isM3u8File("video.mp4", "video/mp4")).toBe(false);
      expect(isM3u8File("document.pdf", "application/pdf")).toBe(false);
    });
  });

  describe("parseM3u8Content", () => {
    it("should parse valid M3U8 playlist", () => {
      const content = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:10
#EXTINF:9.9,
segment0.ts
#EXTINF:9.9,
segment1.ts
#EXTINF:3.0,
segment2.ts
#EXT-X-ENDLIST`;

      const result = parseM3u8Content(content);

      expect(result.isValid).toBe(true);
      expect(result.segments).toHaveLength(3);
      expect(result.segments[0]).toEqual({
        uri: "segment0.ts",
        duration: 9.9,
        title: undefined,
      });
      expect(result.targetDuration).toBe(10);
      expect(result.duration).toBeCloseTo(22.8);
      expect(result.isLivePlaylist).toBe(false);
    });

    it("should detect live playlist", () => {
      const content = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:10
#EXTINF:10.0,
segment0.ts`;

      const result = parseM3u8Content(content);

      expect(result.isValid).toBe(true);
      expect(result.isLivePlaylist).toBe(true);
    });

    it("should handle empty or invalid content", () => {
      expect(parseM3u8Content("").isValid).toBe(false);
      expect(parseM3u8Content("#EXTM3U").isValid).toBe(false);
      expect(parseM3u8Content("not a playlist").isValid).toBe(false);
    });
  });

  describe("resolveSegmentUrl", () => {
    it("should resolve relative URLs", () => {
      const baseUrl = "https://example.com/videos/playlist.m3u8";
      const segmentPath = "segment0.ts";

      const result = resolveSegmentUrl(baseUrl, segmentPath);

      expect(result).toBe("https://example.com/videos/segment0.ts");
    });

    it("should keep absolute URLs unchanged", () => {
      const baseUrl = "https://example.com/videos/playlist.m3u8";
      const segmentPath = "https://cdn.example.com/segment0.ts";

      const result = resolveSegmentUrl(baseUrl, segmentPath);

      expect(result).toBe("https://cdn.example.com/segment0.ts");
    });

    it("should handle nested paths", () => {
      const baseUrl = "https://example.com/videos/stream/playlist.m3u8";
      const segmentPath = "../segments/segment0.ts";

      const result = resolveSegmentUrl(baseUrl, segmentPath);

      expect(result).toBe("https://example.com/videos/segments/segment0.ts");
    });
  });
});
