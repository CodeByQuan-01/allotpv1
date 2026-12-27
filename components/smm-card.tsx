"use client";

import { useRouter } from "next/navigation";
import { Newspaper } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import type { SmmCardProps } from "@/components/data";

const optionLabel: Record<string, string> = {
  a: "Option A — Standard",
  b: "Option B — Backup",
};

export function SmmCard({ name, option, fromKobo }: SmmCardProps) {
  const router = useRouter();

  return (
    <div className="flex flex-col gap-3 border border-border rounded-xl p-4 hover:border-primary/50 hover:shadow-sm transition-all">
      <div className="flex items-center gap-3">
        <Newspaper size={18} weight="regular" className="text-muted-foreground shrink-0" />
        <h3 className="font-sans font-semibold text-foreground">{name}</h3>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-mono font-bold text-primary tabular-nums">
          ₦{formatNaira(fromKobo)}
        </span>
        <span className="text-xs px-2 py-1 rounded border border-border text-muted-foreground">
          {optionLabel[option]}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => router.push("/smm")}
      >
        Order →
      </Button>
    </div>
  );
}

function formatNaira(kobo: number): string {
  const naira = Math.floor(kobo / 100);
  const remainder = kobo % 100;
  return `${naira}.${remainder.toString().padStart(2, "0")}`;
}
