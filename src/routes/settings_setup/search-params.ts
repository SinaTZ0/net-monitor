import { z } from "zod";

/*===== Group Setup Search =====*/
// The switches to set up together, chosen on the devices page. In the address, so a reload reads the same switches.

export const groupSetupSearchSchema = z.object({
  ids: z.array(z.int().positive()).max(500).default([]).catch([]),
});

export type GroupSetupSearch = z.infer<typeof groupSetupSearchSchema>;
