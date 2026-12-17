
const PATHS = {
  prize: "<circle class=\"f\" cx=\"12\" cy=\"13\" r=\"8\"/><circle cx=\"12\" cy=\"13\" r=\"8\"/><path d=\"M8.6 10.2h6.8M12 10.2v6.6\"/><ellipse cx=\"12\" cy=\"12.7\" rx=\"3.6\" ry=\"1.1\"/><path class=\"g\" d=\"M19.5 2.5v3.2M17.9 4.1h3.2\"/>",
  onerule: "<rect class=\"f\" x=\"3\" y=\"17\" width=\"18\" height=\"4\" rx=\"1.2\"/><path d=\"M3 17h18\"/><path class=\"g\" d=\"M3.5 12.5l4-4.5 3.2 3 4.3-5 5.5 4.5\"/><path d=\"M6 14.6h.01M10 14.6h.01M14 14.6h.01M18 14.6h.01\"/>",
  platform: "<rect class=\"f\" x=\"2.5\" y=\"4\" width=\"13.5\" height=\"10\" rx=\"2\"/><rect x=\"2.5\" y=\"4\" width=\"13.5\" height=\"10\" rx=\"2\"/><path d=\"M6.5 18h6M9.3 14v4\"/><rect class=\"f\" x=\"15.5\" y=\"9\" width=\"6\" height=\"11\" rx=\"1.6\"/><rect x=\"15.5\" y=\"9\" width=\"6\" height=\"11\" rx=\"1.6\"/><path class=\"g\" d=\"M5.3 11.2l2.4-2.4 2 2 3-3\"/>",
  twice: "<path d=\"M4.6 9.2A8 8 0 0 1 19 7.4\"/><path d=\"M19.2 3.4v4.2H15\"/><path d=\"M19.4 14.8A8 8 0 0 1 5 16.6\"/><path d=\"M4.8 20.6v-4.2H9\"/><path class=\"g\" d=\"M8.8 12.1l2.2 2.2 4.2-4.4\"/>",
  pick: "<path class=\"f\" d=\"M2.8 20l1.6-5.2h6.2l1.6 5.2zM12 20l1.6-5.2h6.2l1.6 5.2zM7.4 13.6L9 8.4h6.2l1.6 5.2z\"/><path d=\"M2.8 20l1.6-5.2h6.2l1.6 5.2zM12 20l1.6-5.2h6.2l1.6 5.2zM7.4 13.6L9 8.4h6.2l1.6 5.2z\"/><path class=\"g\" d=\"M12 3v2.6M8.4 4.2l1 1.6M15.6 4.2l-1 1.6\"/>",
  target: "<circle class=\"f\" cx=\"11\" cy=\"13\" r=\"8\"/><circle cx=\"11\" cy=\"13\" r=\"8\"/><circle cx=\"11\" cy=\"13\" r=\"4.4\"/><circle cx=\"11\" cy=\"13\" r=\"1.1\"/><path class=\"g\" d=\"M11 13l8.6-8.6M16.4 4h3.6v3.6\"/>",
  floor: "<path class=\"f\" d=\"M12 3l7 3v5.2c0 4.4-3 7.4-7 8.8-4-1.4-7-4.4-7-8.8V6z\"/><path d=\"M12 3l7 3v5.2c0 4.4-3 7.4-7 8.8-4-1.4-7-4.4-7-8.8V6z\"/><path class=\"g\" d=\"M8.2 12.6h7.6M12 8.4v4.2\"/>",
  strategy: "<circle class=\"f\" cx=\"5\" cy=\"18\" r=\"2.6\"/><circle class=\"f\" cx=\"19\" cy=\"6\" r=\"2.6\"/><circle cx=\"5\" cy=\"18\" r=\"2.6\"/><circle cx=\"19\" cy=\"6\" r=\"2.6\"/><path class=\"g\" d=\"M7.6 18H14a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6.4\"/>",
  size: "<rect class=\"f\" x=\"3\" y=\"10.6\" width=\"18\" height=\"2.8\" rx=\"1.4\"/><path d=\"M3 12h18\"/><circle class=\"f\" cx=\"14.5\" cy=\"12\" r=\"3.4\"/><circle cx=\"14.5\" cy=\"12\" r=\"3.4\"/><path class=\"g\" d=\"M5 6.5v.2M9.5 6.5v.2M14.5 6.5v.2M19 6.5v.2M5 17.5v.2M19 17.5v.2\"/>",
  keep100: "<path class=\"f\" d=\"M12 2.8l2.4 1.7 2.9-.2 1 2.7 2.4 1.7-.9 2.8.9 2.8-2.4 1.7-1 2.7-2.9-.2L12 21.2l-2.4-1.7-2.9.2-1-2.7-2.4-1.7.9-2.8-.9-2.8 2.4-1.7 1-2.7 2.9.2z\"/><path d=\"M12 2.8l2.4 1.7 2.9-.2 1 2.7 2.4 1.7-.9 2.8.9 2.8-2.4 1.7-1 2.7-2.9-.2L12 21.2l-2.4-1.7-2.9.2-1-2.7-2.4-1.7.9-2.8-.9-2.8 2.4-1.7 1-2.7 2.9.2z\"/><path class=\"g\" d=\"M9.2 14.8l5.6-5.6\"/><circle class=\"g\" cx=\"9.6\" cy=\"9.6\" r=\"1\"/><circle class=\"g\" cx=\"14.4\" cy=\"14.4\" r=\"1\"/>",
  nodaily: "<rect class=\"f\" x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"2.6\"/><rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"2.6\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/><path class=\"g\" d=\"M6.5 18.5l11-6.5\"/>",
  free: "<rect class=\"f\" x=\"4\" y=\"12\" width=\"3.6\" height=\"8\" rx=\"1\"/><rect class=\"f\" x=\"10.2\" y=\"5\" width=\"3.6\" height=\"15\" rx=\"1\"/><rect class=\"f\" x=\"16.4\" y=\"9\" width=\"3.6\" height=\"11\" rx=\"1\"/><rect x=\"4\" y=\"12\" width=\"3.6\" height=\"8\" rx=\"1\"/><rect x=\"10.2\" y=\"5\" width=\"3.6\" height=\"15\" rx=\"1\"/><rect x=\"16.4\" y=\"9\" width=\"3.6\" height=\"11\" rx=\"1\"/><path class=\"g\" d=\"M2.5 21.2h19\"/>",
  fast: "<circle class=\"f\" cx=\"11\" cy=\"12.5\" r=\"7.6\"/><circle cx=\"11\" cy=\"12.5\" r=\"7.6\"/><path d=\"M8 10h6M11 10v5.8\"/><ellipse cx=\"11\" cy=\"12.3\" rx=\"3.2\" ry=\"1\"/><path class=\"g\" d=\"M18.8 5.4l2-2M20.4 9.4h2.2M17.4 2.2l.4-1\"/>",
  news: "<path class=\"f\" d=\"M3 9.6v4.8l10.5 4.8V4.8z\"/><path d=\"M3 9.6v4.8l10.5 4.8V4.8z\"/><path d=\"M6 15.4v3.1a1.6 1.6 0 0 0 3.2 0v-1.6\"/><path class=\"g\" d=\"M17.6 8.6v6.8M21 8.6v6.8\"/>",
  nohedge: "<path d=\"M3.5 8h13.5l-3.2-3.2M20.5 16H7l3.2 3.2\"/><path class=\"g\" d=\"M5.5 20.5l13-17\"/>",
  ninety: "<path class=\"f\" d=\"M7 3.2h10v3a5 5 0 0 1-5 5 5 5 0 0 1-5-5zM7 20.8h10v-3a5 5 0 0 0-5-5 5 5 0 0 0-5 5z\"/><path d=\"M7 3.2h10v3a5 5 0 0 1-5 5 5 5 0 0 1-5-5zM7 20.8h10v-3a5 5 0 0 0-5-5 5 5 0 0 0-5 5z\"/><path d=\"M5 3.2h14M5 20.8h14\"/><path class=\"g\" d=\"M10 18.2h4\"/>",
  ticket: "<path class=\"f\" d=\"M3 7.2A2.2 2.2 0 0 1 5.2 5h13.6A2.2 2.2 0 0 1 21 7.2v2.2a2.6 2.6 0 0 0 0 5.2v2.2a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 16.8v-2.2a2.6 2.6 0 0 0 0-5.2z\"/><path d=\"M3 7.2A2.2 2.2 0 0 1 5.2 5h13.6A2.2 2.2 0 0 1 21 7.2v2.2a2.6 2.6 0 0 0 0 5.2v2.2a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 16.8v-2.2a2.6 2.6 0 0 0 0-5.2z\"/><path class=\"g\" d=\"M14.6 6.4v1.6M14.6 11.2v1.6M14.6 16v1.6\"/>",
  layers: "<path class=\"f\" d=\"M12 3.2l9 5-9 5-9-5z\"/><path d=\"M12 3.2l9 5-9 5-9-5z\"/><path class=\"g\" d=\"M3 12.6l9 5 9-5\"/><path d=\"M3 16.6l9 5 9-5\"/>",
  arrow: "<path style=\"stroke:currentColor\" d=\"M14.5 6l-6 6 6 6\"/>",
  check: "<path style=\"stroke:currentColor\" d=\"M5 12.5l4.5 4.5L19 7\"/>",
} as const;

export type TargetIconName = keyof typeof PATHS;

export function TargetIcon({ name, className }: { name: TargetIconName; className?: string }) {
  return <svg className={className ? `tci ${className}` : "tci"} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATHS[name] }} />;
}

export function TargetIconTile({ name, small = false }: { name: TargetIconName; small?: boolean }) {
  return (
    <span className={small ? "tc-ico sm" : "tc-ico"}>
      <TargetIcon name={name} />
    </span>
  );
}

export function TargetIconDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="tcg-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff2b8" />
          <stop offset=".5" stopColor="#ffd15a" />
          <stop offset="1" stopColor="#d39a16" />
        </linearGradient>
        <linearGradient id="tcg-green" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4ff0a0" stopOpacity=".38" />
          <stop offset="1" stopColor="#14995a" stopOpacity=".16" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function TwiceMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path stroke="#2a1c02" d="M4.6 9.2A8 8 0 0 1 19 7.4" />
      <path stroke="#2a1c02" d="M19.2 3.4v4.2H15" />
      <path stroke="#2a1c02" d="M19.4 14.8A8 8 0 0 1 5 16.6" />
      <path stroke="#2a1c02" d="M4.8 20.6v-4.2H9" />
      <path stroke="#0b5d36" d="M8.8 12.1l2.2 2.2 4.2-4.4" />
    </svg>
  );
}
