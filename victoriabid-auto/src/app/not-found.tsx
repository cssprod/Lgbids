import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid place-items-center gap-3 py-24 text-center">
      <h1 className="text-xl font-semibold">That bid could not be found.</h1>
      <p className="text-sm text-muted-foreground">It may have been removed when its source was cleared.</p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>Back to the Approval Queue</Link>
    </div>
  );
}
