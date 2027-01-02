import type { Prisma } from "@prisma/client";
import { SEED_SCALES, SEED_SCHEME, SEED_TEMPLATES } from "@/lib/results/seed-templates";
import { buildSchoolSeeds, schoolSeedId } from "@/lib/results/school-template-seed";
import type { Definition } from "@/lib/results/school-templates-rules";
import { SCHOOL } from "@/schools";

/// A card template's description with a school's own word in it ("Al-Eeman pre-school report card"). `seed-templates.ts` keeps the first school's, because the migrations were made from it.
const describedFor = (description: string, word: string) => description.replace("Al-Eeman", word);
const OWN_WORD = SCHOOL.reportCard.bigWord.fallback;
const own = SEED_TEMPLATES.map((t) => ({ ...t, description: describedFor(t.description, OWN_WORD) }));

/// The four masters of the school's printed cards (task 0120), typed. See school-template-seed.ts.
export const SCHOOL_SEEDS = buildSchoolSeeds(own, SEED_SCHEME, SEED_SCALES) as readonly {
  id: string;
  key: string;
  name: string;
  description: string;
  layoutCode: string;
  definition: Definition;
}[];

/// The migrations write the masters with the first school's name in their descriptions, on every new database. The set-up page calls this before it seeds a branch from them, so another school's fresh
/// install says its own name (task 0196). A description somebody has changed is left alone, and for the first school there is nothing to do.
export async function nameSeededMasters(tx: Pick<Prisma.TransactionClient, "schoolResultTemplate">, word = OWN_WORD): Promise<void> {
  for (const t of SEED_TEMPLATES) {
    const description = describedFor(t.description, word);
    if (description === t.description) continue;
    await tx.schoolResultTemplate.updateMany({ where: { id: schoolSeedId(t.key), description: t.description }, data: { description } });
  }
}

/// The migrations write a master for every printed card there is. The set-up page keeps those this school has (`reportCard.cards`) and archives the others before it seeds a branch, so a nursery and primary
/// school does not start with secondary cards, and with a grade scale to confirm that is not its own (task 0196). For the first school, which has them all, there is nothing to archive.
export async function keepOwnCards(
  tx: Pick<Prisma.TransactionClient, "schoolResultTemplate">,
  cards: readonly string[] = SCHOOL.reportCard.cards,
): Promise<void> {
  await tx.schoolResultTemplate.updateMany({
    where: { archivedAt: null, layoutCode: { notIn: [...cards] } },
    data: { archivedAt: new Date() },
  });
}
