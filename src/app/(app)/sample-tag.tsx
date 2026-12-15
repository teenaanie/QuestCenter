/** Marks demo data, which will be removed at go-live (0037). */
export function SampleTag({ on }: { on?: boolean }) {
  if (!on) return null;
  return (
    <span className="chip sample" title="Sample data for demos and testing. It will be removed before real use.">Sample</span>
  );
}
