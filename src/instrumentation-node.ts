import { portalSecretProblem } from "@/lib/portal/secret";
import { SCHOOL } from "@/schools";

/// Exits the process (code 1) when a required secret is missing or weak. Why exit and not just throw: when `register()` throws, Next 16 logs
/// "Failed to prepare server" but the process stays up and answers every request with a 500 (verified 2026-10-19), so a supervisor never sees a crash and
/// never restarts or alerts. Exiting is what "refuse to start" means. The message names the variable and never contains the secret.
export function checkRequiredSecrets(
  env: Record<string, string | undefined> = process.env,
  exit: (code: number) => never = process.exit,
): void {
  const problems = [portalSecretProblem(env)].filter((problem): problem is string => problem !== null);
  if (problems.length === 0) return;

  console.error(
    [
      "",
      "The server cannot start: a required secret is missing or too weak.",
      ...problems.map((problem) => `  - ${problem}`),
      "Generate a secret with: openssl rand -base64 48   (see .env.example)",
      "",
    ].join("\n"),
  );
  exit(1);
}

/// Exits the process when NEXT_PUBLIC_SCHOOL names another school than the one this build was made for (task 0196). The school is fixed when the build is made, so the variable alone cannot change it: the
/// server would otherwise start and show one school's name, fees and bank accounts on another's address. Not set means "whatever was built".
export function checkSchoolOfBuild(
  env: Record<string, string | undefined> = process.env,
  exit: (code: number) => never = process.exit,
  built: string = SCHOOL.id,
): void {
  const asked = env.NEXT_PUBLIC_SCHOOL?.trim();
  if (!asked || asked === built) return;
  console.error(
    [
      "",
      `The server cannot start: this build is for the school "${built}", but NEXT_PUBLIC_SCHOOL is "${asked}".`,
      "  - The school is fixed when the build is made. Build again with the variable set, then start.",
      "  - If it was set when the build was made, the school has no case in src/schools/index.ts.",
      "",
    ].join("\n"),
  );
  exit(1);
}
