'use server';
import { recordPublicEvent as record } from '@/lib/campaigns/public';
export async function recordPublicEvent(input: unknown) { return record(input); }
