'use server';
import * as campaigns from '@/lib/campaigns/service';
export async function saveCampaignDraft(input: unknown) { return campaigns.saveCampaignDraft(input); }
export async function approveAndActivateCampaign(input: unknown) { return campaigns.approveAndActivateCampaign(input); }
export async function endCampaign(input: unknown) { return campaigns.endCampaign(input); }
export async function confirmInStoreDisclosure(input: unknown) { return campaigns.confirmInStoreDisclosure(input); }
