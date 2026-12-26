export function Logo({ light = false, suffix }: { light?: boolean; suffix?: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="9" fill={light ? '#fff' : '#0b3d2e'} />
        <path d="M9 21V11a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v10" fill="none" stroke="#f2b705" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M8 25l3-3m13 3l-3-3M11 17h10" stroke={light ? '#0b3d2e' : '#fff'} strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span className={`text-[17px] font-bold tracking-tight ${light ? 'text-white' : 'text-ink'}`}>
        RailFlow{suffix && <span className={`ml-1.5 font-medium ${light ? 'text-brand-200' : 'text-slate-400'}`}>{suffix}</span>}
      </span>
    </span>
  );
}
