import { runIngest } from "../src/lib/pipeline";
import { prisma } from "../src/lib/db";

const result = await runIngest("manual");
console.log(result);
const rows = await prisma.tender.findMany({ orderBy: { score: "desc" }, include: { bidPackage: true } });
for (const t of rows) console.log(`${String(t.score ?? "-").padStart(3)} ${t.decision.padEnd(6)} ${t.status.padEnd(8)} ${t.bidPackage ? "$" + t.bidPackage.totalPrice.toLocaleString() : ""}  ${t.title}`);
await prisma.$disconnect();
