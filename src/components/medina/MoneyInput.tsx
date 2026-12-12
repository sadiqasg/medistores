import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  value: string;
  onValueChange: (raw: string) => void;
  allowNegative?: boolean;
};

function withCommas(raw: string) {
  if (!raw || raw === "-") return raw;
  const [int = "", dec] = raw.split(".");
  const formatted = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return dec !== undefined ? `${formatted}.${dec}` : formatted;
}

export function MoneyInput({ value, onValueChange, allowNegative = false, ...props }: Props) {
  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      value={withCommas(value)}
      onChange={(e) => {
        const text = e.target.value.replace(/,/g, "");
        const negative = allowNegative && text.startsWith("-");
        let raw = text.replace(/[^\d.]/g, "");
        const dot = raw.indexOf(".");
        if (dot !== -1) {
          // one decimal point, max 2 decimal places
          raw = raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, "").slice(0, 2);
        }
        onValueChange((negative ? "-" : "") + raw);
      }}
    />
  );
}