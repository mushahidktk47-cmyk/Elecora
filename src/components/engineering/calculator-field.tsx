import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface CalculatorFieldProps {
  id: string;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * The reusable input shape every calculator uses: a label, a numeric
 * input, and its unit.
 *
 * Note: the unit is currently a fixed label, not a dropdown selector.
 * A unit-selector dropdown (e.g. switching between V/mV/kV) needs the
 * Select component, which is deliberately deferred until a calculator
 * actually needs unit conversion — see Phase 2 component scope.
 *
 * `disabled` is used by calculators (e.g. Power) where the user must
 * fill exactly N of several fields — the remaining field(s) get
 * disabled once N are filled, guiding the user rather than just
 * warning them after the fact.
 */
export function CalculatorField({
  id,
  label,
  unit,
  value,
  onChange,
  placeholder,
  error,
  disabled,
  className,
}: CalculatorFieldProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-11 pr-14 font-mono tabular-nums"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground"
        >
          {unit}
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
