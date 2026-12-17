export const FRAUD = {
  scanEveryMinutes: 10,

  ipMaxUsersForMedium: 4,

  hedgeWindowSeconds: 60,
  hedgeVolumeRatio: 1.3,
  hedgeMinMatches: 2,

  passingMinTrades: 3,
  passingMinShare: 0.3,

  concentrationMedium: 0.5,
  concentrationHigh: 0.8,
  concentrationMinProfit: 0.01,

  shortTradeSeconds: 15,
  shortMinCount: 5,
  shortMinWinRate: 0.7,
  shortMinProfitShare: 0.3,

  botMinTrades: 10,
  botMaxVariation: 0.1,

  riskPoints: { low: 5, medium: 20, high: 40 },
} as const;
