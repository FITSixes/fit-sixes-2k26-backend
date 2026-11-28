import { z } from 'zod';

export const normalizedEmailSchema = z
  .string()
  .trim()
  .email('Please provide a valid email address')
  .max(255, 'Email address must be at most 255 characters')
  .transform((value) => value.toLowerCase());

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

export const organizationTypeSchema = z.enum(['UNIVERSITY', 'INDUSTRY', 'INTERNAL']);

export const signupBodySchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120, 'Full name must be at most 120 characters'),
  email: normalizedEmailSchema,
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s\-()]{7,30}$/, 'Please provide a valid phone number'),
  organizationType: organizationTypeSchema,
  organizationName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(150, 'Organization name must be at most 150 characters'),
  password: strongPasswordSchema,
});

export const loginBodySchema = z.object({
  email: normalizedEmailSchema,
  password: z
    .string()
    .min(1, 'Password is required')
    .max(128, 'Password must be at most 128 characters'),
});

export const verifyEmailBodySchema = z.object({
  token: z.string().trim().min(1, 'Verification token is required'),
});

export const forgotPasswordBodySchema = z.object({
  email: normalizedEmailSchema,
});

export const resetPasswordBodySchema = z.object({
  token: z.string().trim().min(1, 'Reset token is required'),
  newPassword: strongPasswordSchema,
});

export type SignupBody = z.infer<typeof signupBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
export type VerifyEmailBody = z.infer<typeof verifyEmailBodySchema>;
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;
