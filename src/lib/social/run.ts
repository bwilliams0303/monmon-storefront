// The real Instagram sync, wired to sharp, S3 and the network. Used by the InstagramSync Lambda
// (src/jobs/instagram-sync.ts) and by the admin's "Refresh now". No "server-only" or "@/" imports: it
// runs outside Next.js too.
import type { Db } from "../db";
import { processSocialImage } from "../images/process";
import { syncInstagram, type InstagramSyncResult } from "./instagram-sync";
import { createSocialStorage, type SocialConfig } from "./storage";

export function runInstagramSync(args: {
  db: Db;
  config: SocialConfig;
  /** PASSWORD_RESET_SECRET */
  secret: string;
  /** The InstagramAccessToken secret's value, if set. */
  seedToken?: string;
}): Promise<InstagramSyncResult> {
  return syncInstagram({
    db: args.db,
    fetch,
    processImage: processSocialImage,
    storage: createSocialStorage(args.config),
    now: () => new Date(),
    secret: args.secret,
    seedToken: args.seedToken,
  });
}
