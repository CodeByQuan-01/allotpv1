"use client";

import { useRouter } from "next/navigation";
import { Phone } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import type { OtpAppCardProps } from "@/components/data";

const tierLabel: Record<string, string> = {
  standard: "Option A — Standard",
  backup: "Option B — Backup",
  "high-success": "Option C — High Success",
  premium: "Premium",
};

export function OtpAppCard({ name, tier, fromKobo }: OtpAppCardProps) {
  const router = useRouter();

  return (
    <div className="flex flex-col gap-3 border border-border rounded-xl p-4 hover:border-primary/50 hover:shadow-sm transition-all">
      <div className="flex items-center gap-3">
        <Phone size={18} weight="regular" className="text-muted-foreground shrink-0" />
        <h3 className="font-sans font-semibold text-foreground">{name}</h3>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-mono font-bold text-primary tabular-nums">
          ₦{formatNaira(fromKobo)}
        </span>
        <span className="text-xs px-2 py-1 rounded border border-border text-muted-foreground">
          {tierLabel[tier]}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => router.push("/services")}
      >
        Buy number →
      </Button>
    </div>
  );
}

function formatNaira(kobo: number): string {
  const naira = Math.floor(kobo / 100);
  const remainder = kobo % 100;
  return `${naira}.${remainder.toString().padStart(2, "0")}`;
}
