
export const CERT_DESIGN_VERSION = 2;

export const CERT_W = 1600;
export const CERT_H = 1131;

export const CERTIFICATE_KINDS = ["challenge", "payout"] as const;
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number];

export type CertificateTheme = {
  bg: string[];
  panel: string[];
  edge: string[];
  strand: string;
  strandOp: number;
  candle: string[];
  accent: string;
  accent2: string;
  wmOp: number;
  ink: string;
  muted: string;
  kicker: string;
  title: string | string[];
  label: string;
  body: string;
  name: string[];
  seal: { ink: string; disc: string[] };
  sign: string;
};

export const CERT_THEME: Record<CertificateKind, CertificateTheme> = {
  challenge: {
    bg: ["#FAFBF8", "#EEF3EC"],
    panel: ["#0F3726", "#0A2A1C", "#06180F"],
    edge: ["#6AF5AE", "#1FBF72", "#0B7F48"],
    strand: "#8FE3B0",
    strandOp: 0.22,
    candle: ["#8FF7BE", "#1FBF72", "#0B7F48"],
    accent: "#14704A",
    accent2: "#1FBF72",
    wmOp: 0.09,
    ink: "#0C2318",
    muted: "#687F71",
    kicker: "#14704A",
    title: "#0C2318",
    label: "#687F71",
    body: "#3D5849",
    name: ["#1A8A5A", "#0A3D27"],
    seal: { ink: "#14704A", disc: ["#2FD083", "#14704A", "#0A3D27"] },
    sign: "#0C2318",
  },
  payout: {
    bg: ["#0F3726", "#082015"],
    panel: ["#061810", "#03100A", "#020A06"],
    edge: ["#FFF0B0", "#E2BE62", "#B07D1E"],
    strand: "#E2BE62",
    strandOp: 0.26,
    candle: ["#FFF0B0", "#E2BE62", "#B07D1E"],
    accent: "#E2BE62",
    accent2: "#FFF0B0",
    wmOp: 0.1,
    ink: "#EEF7F1",
    muted: "#9CBCAA",
    kicker: "#8FE3B0",
    title: ["#FFF0B0", "#E2BE62", "#C8962E"],
    label: "#9CBCAA",
    body: "#CFE3D6",
    name: ["#FFF0B0", "#E2BE62", "#C8962E"],
    seal: { ink: "#D9B45A", disc: ["#F7DC8E", "#C8962E", "#7A5513"] },
    sign: "#EEF7F1",
  },
};

export const CERT_X = 520;

export const CERT_FIELDS = {
  challenge: {
    name: { top: 394, size: 136, maxWidth: 980 },
    accountChip: { top: 679 },
    date: { top: 954 },
    number: { right: 1516, top: 1004 },
  },
  payout: {
    amount: { top: 313, size: 104 },
    name: { top: 505, size: 116, maxWidth: 980 },
    date: { top: 954 },
    number: { right: 1516, top: 1004 },
  },
} as const;

export const CERT_TYPE = {
  name: { family: "Great Vibes", weight: 400, lineHeight: 1.1 },
  amount: { family: "Cinzel", weight: 700, letterSpacing: 1.04, lineHeight: 140 },
  date: { family: "Montserrat", weight: 600, size: 21, letterSpacing: 0.42, lineHeight: 25.6 },
  chipLabel: { family: "Montserrat", weight: 500, size: 13, letterSpacing: 2.86, lineHeight: 16 },
  chipValue: { family: "Montserrat", weight: 700, size: 21, letterSpacing: 0.42, lineHeight: 25.6 },
  numberLabel: { family: "Montserrat", weight: 500, size: 13, letterSpacing: 2.86, lineHeight: 16 },
  numberValue: { family: "Montserrat", weight: 600, size: 17, letterSpacing: 0.34, lineHeight: 21 },
} as const;


export const TOURNAMENT_CERT_THEME: CertificateTheme = {
  bg: ["#16120A", "#09080A"],
  panel: ["#221A09", "#110D05", "#060503"],
  edge: ["#FFF0B0", "#E2BE62", "#B07D1E"],
  strand: "#E2BE62",
  strandOp: 0.2,
  candle: ["#FFF0B0", "#E2BE62", "#B07D1E"],
  accent: "#E2BE62",
  accent2: "#FFF0B0",
  wmOp: 0.09,
  ink: "#F6F0E0",
  muted: "#A89A78",
  kicker: "#8FE3B0",
  title: ["#FFF0B0", "#E2BE62", "#C8962E"],
  label: "#A89A78",
  body: "#E5DCC6",
  name: ["#FFF0B0", "#E2BE62", "#C8962E"],
  seal: { ink: "#D9B45A", disc: ["#F7DC8E", "#C8962E", "#7A5513"] },
  sign: "#F6F0E0",
};

export const TOURNAMENT_CERT_FIELDS = {
  place: { top: 286, size: 40 },
  name: { top: 392, size: 116, maxWidth: 980 },
  body: { top: 556, width: 820, size: 27, lineHeight: 37.8 },
  chips: { top: 718 },
  date: { top: 954 },
  number: { right: 1516, top: 1004 },
} as const;

export const TOURNAMENT_CERT_DESIGN_VERSION = 1;
