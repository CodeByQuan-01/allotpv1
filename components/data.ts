export interface OtpAppCardProps {
  name: string;
  tier: "standard" | "backup" | "high-success" | "premium";
  fromKobo: number;
}

export interface SmmCardProps {
  name: string;
  option: "a" | "b";
  fromKobo: number;
}

export const OTP_APPS: OtpAppCardProps[] = [
  { name: "WhatsApp", tier: "standard", fromKobo: 900 },
  { name: "Telegram", tier: "standard", fromKobo: 900 },
  { name: "Google / Gmail", tier: "premium", fromKobo: 1200 },
  { name: "OpenAI / ChatGPT", tier: "premium", fromKobo: 1200 },
  { name: "Netflix", tier: "standard", fromKobo: 900 },
  { name: "Apple", tier: "premium", fromKobo: 1200 },
];

export const SMM_HIGHLIGHTS: SmmCardProps[] = [
  { name: "Instagram Followers", option: "a", fromKobo: 210 },
  { name: "TikTok Views", option: "a", fromKobo: 720 },
  { name: "YouTube Subscribers", option: "b", fromKobo: 2290 },
  { name: "Twitter / X Retweets", option: "b", fromKobo: 6300 },
];
