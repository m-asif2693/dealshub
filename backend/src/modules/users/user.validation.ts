import { z } from 'zod';

export const changePasswordRequestSchema = z.object({
  body: z.object({
    currentPassword: z.string({ error: 'Enter your current password' }).min(1, 'Enter your current password').max(256),
    newPassword: z.string({ error: 'Enter a new password' }).min(1, 'Enter a new password').max(256),
  }),
});
