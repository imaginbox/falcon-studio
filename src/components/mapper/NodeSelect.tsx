import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Ban, Check, ChevronDown, WandSparkles, X } from "lucide-react";
import type { NodeOption } from "../../types";
import { optionKey } from "../../utils/workflow";
import { cn } from "../../utils/cn";
import { Tip } from "../ui/Tip";

interface NodeSelectProps {
  /** only the nodes that make sense for this slot */
  options: NodeOption[];
  /** "node::input" or "" */
  value: string;
  onChange: (key: string) => void;
  /** option picked by the auto-detection (shown with a wand) */
  recommended?: string;
  label: string;
}

interface Pos {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxH: number;
}

const ROW_H = 46;

/** Glass dropdown rendered in a portal (never clipped by the modal), keyboard friendly. */
export function NodeSelect({ options, value, onChange, recommended, label }: NodeSelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<Pos | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const items = useMemo<(NodeOption | null)[]>(() => [null, ...options], [options]);
  const selected = options.find((o) => optionKey(o.node, o.input) === value) ?? null;
  const disabled = options.length === 0;

  const close = useCallback(() => setOpen(false), []);

  const choose = useCallback(
    (o: NodeOption | null) => {
      onChange(o ? optionKey(o.node, o.input) : "");
      setOpen(false);
      trigger.current?.focus();
    },
    [onChange],
  );

  const openMenu = () => {
    if (disabled) return;
    const i = items.findIndex((o) => o && optionKey(o.node, o.input) === value);
    setActive(Math.max(0, i));
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const want = Math.min(300, items.length * ROW_H + 12);
    const below = window.innerHeight - r.bottom - 14;
    const above = r.top - 14;
    const up = below < want && above > below;
    setPos({
      left: r.left,
      width: r.width,
      maxH: Math.max(130, Math.min(want, up ? above : below)),
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
    });
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !menu.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation(); // closes the dropdown, not the whole modal
        close();
        trigger.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((a) => Math.min(items.length - 1, a + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        choose(items[active] ?? null);
      }
    };
    const scroll = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, active, items, choose, close]);

  useEffect(() => {
    if (open) menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, active, pos]);

  return (
    <>
      <Tip label={disabled ? "Aucun nœud compatible" : label} side="top" disabled={open} className="w-full">
        <button
          ref={trigger}
          type="button"
          disabled={disabled}
          onClick={() => (open ? close() : openMenu())}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cn(
            "flex h-12 w-full min-w-0 items-center gap-2 rounded-xl border px-3 text-left transition-all duration-150",
            disabled && "cursor-not-allowed border-white/[0.05] bg-white/[0.02] opacity-60",
            !disabled && !selected && "border-dashed border-white/15 bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.05]",
            !disabled && selected && "border-[#D2FF00]/30 bg-[#D2FF00]/[0.05] hover:border-[#D2FF00]/60",
            open && "border-[#D2FF00]/70 bg-[#D2FF00]/[0.08]",
          )}
        >
          {disabled ? (
            <Ban size={14} className="text-zinc-600" />
          ) : selected ? (
            <span className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-[12px]">
              <span className="shrink-0 rounded bg-[#D2FF00]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#D2FF00]">#{selected.node}</span>
              <span className="truncate text-zinc-100">{selected.type}</span>
              <ArrowRight size={11} className="shrink-0 text-zinc-600" />
              <span className="shrink-0 text-zinc-300">{selected.input}</span>
            </span>
          ) : (
            <span className="flex-1 font-mono text-[12px] text-zinc-600">—</span>
          )}
          {!disabled && <ChevronDown size={14} className={cn("shrink-0 text-zinc-500 transition-transform", open && "rotate-180")} />}
        </button>
      </Tip>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menu}
            role="listbox"
            style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
            className="thin-scroll glass glass-pop fixed z-[210] overflow-y-auto rounded-2xl p-1.5 animate-pop"
          >
            {items.map((o, i) => {
              const key = o ? optionKey(o.node, o.input) : "";
              const isSel = key === value;
              const isActive = i === active;
              return (
                <button
                  key={key || "none"}
                  type="button"
                  role="option"
                  aria-selected={isSel}
                  data-active={isActive}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                  style={{ minHeight: o ? ROW_H : 36 }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors",
                    isActive ? "bg-white/[0.09]" : "bg-transparent",
                  )}
                >
                  {o ? (
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex min-w-0 items-center gap-1.5 font-mono text-[12px]">
                        <span className="shrink-0 font-semibold text-[#D2FF00]">#{o.node}</span>
                        <span className="truncate text-zinc-100">{o.type}</span>
                        <ArrowRight size={11} className="shrink-0 text-zinc-600" />
                        <span className="shrink-0 text-zinc-300">{o.input}</span>
                      </span>
                      <span className="truncate text-[10.5px] text-zinc-500">
                        {o.title}
                        {o.value ? <span className="font-mono text-zinc-600"> · {o.value}</span> : null}
                      </span>
                    </span>
                  ) : (
                    <span className="flex flex-1 items-center gap-2 text-[12px] text-zinc-500">
                      <X size={13} /> Aucun
                    </span>
                  )}
                  {o && recommended === key && (
                    <Tip label="Auto-détecté" side="left">
                      <WandSparkles size={12} className="shrink-0 text-[#D2FF00]" />
                    </Tip>
                  )}
                  {isSel && <Check size={14} className="shrink-0 text-[#D2FF00]" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
