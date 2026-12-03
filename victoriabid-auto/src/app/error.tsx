"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const dbMissing = /no such table|does not exist|SQLITE_ERROR/i.test(error.message);
  return (
    <div className="mx-auto grid max-w-lg gap-3 py-24 text-center">
      <h1 className="text-xl font-semibold">Something went wrong.</h1>
      <p className="text-sm text-muted-foreground">
        {dbMissing ? "The database is not set up yet. Run `npx prisma db push` in the project folder, then reload." : error.message}
      </p>
      <div><Button variant="outline" onClick={reset}>Try again</Button></div>
    </div>
  );
}
