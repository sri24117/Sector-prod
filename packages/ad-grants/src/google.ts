import { scopedDb } from "@sector/db";
import { GatewayUnavailableError, type GoogleAdsGateway, type ComplianceSnapshot } from "./types.js";

// Operators bind the authorized customer to its tenant before allowing a manager credential to read it.
export function authorizedCustomer(org: string) {
  const entries = (process.env.GOOGLE_ADS_ACCOUNTS ?? "").split(",");
  for (const entry of entries) {
    const [tenant, customer, opened] = entry.trim().split(":");
    if (tenant === org && customer && /^\d{10}$/.test(customer) && opened && /^\d{4}-\d{2}-\d{2}$/.test(opened) && Number.isFinite(Date.parse(opened))) return { customer, opened };
  }
  return null;
}
export function adsConfigured() {
  return ["GOOGLE_ADS_DEVELOPER_TOKEN","GOOGLE_OAUTH_CLIENT_ID","GOOGLE_OAUTH_CLIENT_SECRET","GOOGLE_ADS_REFRESH_TOKEN","GOOGLE_ADS_ACCOUNTS"].every(k => !!process.env[k]?.trim());
}
type Row = {
  customer?: {currencyCode: string; timeZone: string};
  campaign?: {id: string; name: string; biddingStrategyType: string};
  conversionAction?: {resourceName: string; name: string; category: string};
  adGroupCriterion?: { keyword: {text: string}; qualityInfo?: {qualityScore?: number}; effectiveCpcBidMicros?: string };
  metrics?: {clicks?: string; impressions?: string; conversions?: number};
  segments?: {date?: string; conversionAction?: string};
  customerAsset?: {asset: string}; campaignAsset?: {asset: string}; adGroupAsset?: {asset: string};
};

export const googleAdsGateway: GoogleAdsGateway = {
  async fetchSnapshot(id, org): Promise<ComplianceSnapshot> {
    const allowed = org && authorizedCustomer(org);
    if (!allowed || allowed.customer !== id || !adsConfigured() || (await scopedDb(org!).organization.get())?.plan !== "max") throw new GatewayUnavailableError();
    const token = await fetch("https://oauth2.googleapis.com/token", {method:"POST", signal:AbortSignal.timeout(15000), redirect:"error", body:new URLSearchParams({
      grant_type:"refresh_token", client_id:process.env.GOOGLE_OAUTH_CLIENT_ID!, client_secret:process.env.GOOGLE_OAUTH_CLIENT_SECRET!, refresh_token:process.env.GOOGLE_ADS_REFRESH_TOKEN!,
    })});
    if (!token.ok) throw new Error("Google authorization failed. Check the configured OAuth grant.");
    const {access_token: bearer} = await token.json() as {access_token?: string};
    if (!bearer) throw new Error("Google did not return an access token.");
    const version = process.env.GOOGLE_ADS_API_VERSION || "v24";
    if (!/^v\d+$/.test(version)) throw new Error("Invalid Google Ads API version.");
    async function query(gaql: string) {
      const rows: Row[] = []; let pageToken: string | undefined;
      do {
        const res = await fetch("https://googleads.googleapis.com/" + version + "/customers/" + id + "/googleAds:search", {
          method:"POST", redirect:"error", signal:AbortSignal.timeout(20000),
          headers: { Authorization:"Bearer " + bearer, "developer-token":process.env.GOOGLE_ADS_DEVELOPER_TOKEN!, "Content-Type":"application/json", ...(process.env.SECTOR_MCC_ID && {"login-customer-id":process.env.SECTOR_MCC_ID.replace(/-/g,"")}) },
          body:JSON.stringify({query:gaql, pageToken}),
        });
        if (!res.ok) throw new Error("Google Ads reporting request failed (HTTP " + res.status + ").");
        const page = await res.json() as {results?: Row[]; nextPageToken?: string};
        rows.push(...(page.results ?? [])); pageToken = page.nextPageToken;
        if (rows.length > 100000) throw new Error("Google Ads account exceeds the supported report size.");
      } while (pageToken);
      return rows;
    }
    const customer = (await query("SELECT customer.currency_code, customer.time_zone FROM customer"))[0]?.customer;
    if (!customer || customer.currencyCode !== "USD") throw new Error("Compliance checks currently require a USD Ad Grants account.");
    const today = new Intl.DateTimeFormat("en-CA",{timeZone:customer.timeZone, year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const prior = (days: number) => new Date(Date.parse(today + "T00:00:00Z") - days * 86400000).toISOString().slice(0,10);
    const start = prior(30), end = prior(1);
    const stats = await query("SELECT segments.date, metrics.clicks, metrics.impressions FROM customer WHERE segments.date BETWEEN '" + prior(60) + "' AND '" + end + "'");
    const ctr = (current: boolean) => {
      const slice = stats.filter(row => (row.segments!.date! >= start) === current);
      const impressions = slice.reduce((sum,r) => sum + Number(r.metrics?.impressions || 0),0);
      return impressions ? slice.reduce((sum,r) => sum + Number(r.metrics?.clicks || 0),0) / impressions : 0;
    };
    const [actions, conversions, campaigns, groups, keywords, ...links] = await Promise.all([
      query("SELECT conversion_action.resource_name, conversion_action.name, conversion_action.category FROM conversion_action WHERE conversion_action.status = 'ENABLED'"),
      query("SELECT segments.conversion_action, metrics.conversions FROM customer WHERE segments.date BETWEEN '" + start + "' AND '" + end + "'"),
      query("SELECT campaign.id, campaign.name, campaign.bidding_strategy_type FROM campaign WHERE campaign.status = 'ENABLED'"),
      query("SELECT campaign.id, ad_group.id FROM ad_group WHERE campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'"),
      query("SELECT campaign.id, campaign.name, ad_group_criterion.keyword.text, ad_group_criterion.quality_info.quality_score, ad_group_criterion.effective_cpc_bid_micros FROM keyword_view WHERE campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED' AND ad_group_criterion.status = 'ENABLED' AND ad_group_criterion.negative = FALSE"),
      ...["customer_asset","campaign_asset","ad_group_asset"].map(table => query("SELECT " + table + ".asset FROM " + table + " WHERE " + table + ".field_type = 'SITELINK' AND " + table + ".status = 'ENABLED'")),
    ]);
    const campaignName = (c: NonNullable<Row["campaign"]>) => c.name + " (" + c.id + ")";
    return {
      accountCreatedAt:allowed.opened, ctrLast30d:ctr(true), ctrPrev30d:ctr(false),
      conversionActions:actions!.map(r => ({name:r.conversionAction!.name, category:r.conversionAction!.category, conversionsLast30d:conversions!.filter(c => c.segments?.conversionAction === r.conversionAction!.resourceName).reduce((n,c) => n + Number(c.metrics?.conversions || 0),0)})),
      campaigns:campaigns!.map(r => ({name:campaignName(r.campaign!), biddingStrategy:r.campaign!.biddingStrategyType === "TARGET_SPEND" ? "MAXIMIZE_CLICKS" : r.campaign!.biddingStrategyType, adGroupCount:groups!.filter(g => g.campaign!.id === r.campaign!.id).length})),
      keywords:keywords!.map(r => ({text:r.adGroupCriterion!.keyword.text, campaign:campaignName(r.campaign!), qualityScore:r.adGroupCriterion!.qualityInfo?.qualityScore ?? null, maxCpcUsd:r.adGroupCriterion!.effectiveCpcBidMicros == null ? null : Number(r.adGroupCriterion!.effectiveCpcBidMicros)/1e6})),
      uniqueSitelinkCount:new Set(links.flat().map(r => (r.customerAsset ?? r.campaignAsset ?? r.adGroupAsset)!.asset)).size,
    };
  },
};

