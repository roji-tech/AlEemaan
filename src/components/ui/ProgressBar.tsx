/// A bar beside words that already say the figure (so it is hidden from screen readers). The track and the fill are set here: the browser's own empty bar is a solid grey line that reads
/// as complete.
export function ProgressBar({ value, max }: { value: number; max: number }) {
  return (
    <progress
      aria-hidden="true"
      className="mt-1 h-2 w-full appearance-none overflow-hidden rounded-full bg-surface-2 [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-surface-2 [&::-webkit-progress-value]:bg-brand"
      value={value}
      max={Math.max(max, 1)}
    />
  );
}
