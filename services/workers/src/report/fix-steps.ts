import type { Action } from "./types.js";
import { PLATFORM_NAMES, type SitePlatform } from "./platform.js";

// Copy-paste steps for each fix, per website platform. Used where SEctOr's one-click WordPress fix
// cannot run (any non-WordPress site) and as manual steps on WordPress too. Plain, fixed text: no AI.
// Builders move menus around between plans and years, so each platform's text names the area to
// look in, and the report says to check the builder's own help if a menu has moved.

export interface FixSteps {
  steps: string[];
  /** Code to paste, already escaped for where it is pasted. The renderer escapes it again for display. */
  snippet?: { label: string; code: string };
}

export interface SnippetContext {
  organizationName: string;
  siteUrl: string;
  socialUrls: string[];
}

interface Places {
  pageSeo: string; // where a page's title and search description are edited
  headCode: string | null; // where code can go in the <head> of every page; null = the platform does not allow it
  imageAlt: string;
  heading: string;
  redirects: string;
  sharePreview: string;
  language: string;
  https: string;
  viewport: string;
  socialLinks: string;
  speed: string;
}

const PLACES: Record<Exclude<SitePlatform, "unknown">, Places> = {
  wordpress: {
    pageSeo: "Open the page in the WordPress editor and scroll to your SEO plugin's box (for example Yoast or Rank Math) below or beside the content.",
    headCode: "Use a header-code plugin (for example WPCode) and add the code to the site-wide header, or ask SEctOr to apply its one-click fix.",
    imageAlt: "Go to Media, Library, click the image and fill in Alt Text. Images already placed in a page also need it in the page editor's image block settings.",
    heading: "In the page editor, make the page's main title the only Heading 1 block (H1); change other big titles to Heading 2.",
    redirects: "Install a redirect plugin (for example Redirection) and point each broken address to the right page.",
    sharePreview: "In your SEO plugin's box on the page, open the Social tab and set a title, description and image.",
    language: "Go to Settings, General, and choose the right Site Language.",
    https: "Ask your hosting company to turn on a free SSL certificate, then change both addresses in Settings, General to start with https://.",
    viewport: "Most themes add this already. If yours does not, switch to a mobile-friendly theme or ask your web person to add the line below to the theme header.",
    socialLinks: "Add your profiles in Appearance, Menus (a social links menu) or in the theme's footer settings.",
    speed: "Install an image compression plugin, remove plugins you no longer use, and use a caching plugin your host recommends.",
  },
  wix: {
    pageSeo: "In the Wix editor, open Pages & Menu, click the three dots next to the page, and choose SEO basics. Set the title tag and meta description there.",
    headCode: "In your Wix dashboard, go to Settings, then Custom code (under Advanced), click Add Custom Code, paste the code, choose All pages and place it in the Head. Wix needs a premium plan with a connected domain for this.",
    imageAlt: "In the Wix editor, click the image, choose Settings, and fill in \"What's in the image?\".",
    heading: "In the Wix editor, select the page's main title, open the text settings and choose Heading 1. Use Heading 2 for other titles.",
    redirects: "In your Wix dashboard, go to Marketing & SEO, then SEO, then the URL redirect manager, and point each broken address to the right page.",
    sharePreview: "In Pages & Menu, open the page's SEO basics, then the Social share tab, and add an image, title and description.",
    language: "In your Wix dashboard, go to Settings, then Language & region, and check the site language.",
    https: "Wix serves sites over https. If your address still shows http, go to Settings, check SSL/HTTPS, or contact Wix support.",
    viewport: "Wix adds this for you. Open the mobile view in the editor and fix anything that looks broken.",
    socialLinks: "In the editor, click Add Elements, then Social, add a Social Bar and link your profiles.",
    speed: "Compress big images before uploading, remove apps you no longer use, and keep heavy video and animation off the first screen.",
  },
  squarespace: {
    pageSeo: "Open Pages, hover over the page, click the gear icon and open the SEO tab. Set the SEO title and description.",
    headCode: "Go to Settings, then Advanced (Developer tools on newer accounts), then Code Injection, and paste the code in the Header box. Code Injection needs a plan above Personal.",
    imageAlt: "Edit the page, click the image block, open its edit menu and fill in the image's alt text (sometimes called the image description or filename).",
    heading: "Edit the page, select the main title and choose Heading 1 from the text style menu. Use Heading 2 for other titles.",
    redirects: "Go to Settings, then Advanced (Developer tools), then URL Mappings, and add a line like /old-page -> /new-page 301 for each broken address.",
    sharePreview: "Open the page's settings (gear icon) and set the Social Image. The site-wide one is under Settings, Marketing, SEO.",
    language: "Go to Settings, then Language & region, and check the site language.",
    https: "Go to Settings, then Domains, then SSL, and choose Secure. Squarespace includes the certificate.",
    viewport: "Squarespace adds this for you. Preview the mobile view and fix anything that looks broken.",
    socialLinks: "Go to Settings, then Social links, add your profiles, then add a Social Links block to your footer.",
    speed: "Upload images under 500 KB, remove unused blocks and third-party scripts, and avoid autoplay video at the top of the page.",
  },
  shopify: {
    pageSeo: "In Shopify admin, open the page (Online Store, Pages), scroll to Search engine listing and click Edit to set the title and description.",
    headCode: "Go to Online Store, Themes, click the three dots (Actions) and Duplicate the theme as a backup. Then choose Edit code, open layout/theme.liquid and paste the code just before </head>.",
    imageAlt: "Open Content, Files (or the product's media), click the image and add alt text.",
    heading: "In the theme editor, check the section headings: most themes make the first heading the main heading. Ask your web person if the page shows two.",
    redirects: "Go to Online Store, Navigation (or Content, Menus), then URL Redirects, and add one for each broken address.",
    sharePreview: "Go to Online Store, Preferences, and upload a Social sharing image.",
    language: "Go to Settings, Languages, and check the default language.",
    https: "Shopify includes SSL. Go to Settings, Domains, and check the certificate shows as active.",
    viewport: "Shopify themes add this for you. Preview the mobile view in the theme editor.",
    socialLinks: "Open the theme editor, then Theme settings, then Social media, and add your profile links.",
    speed: "Remove apps you no longer use, compress big images, and keep the home page to a few sections.",
  },
  webflow: {
    pageSeo: "In the Designer, open the Pages panel, click the gear next to the page, and fill in the SEO settings (title tag and meta description).",
    headCode: "Go to Site settings, Custom code, paste the code in Head code, save and publish. Custom code needs a paid site plan.",
    imageAlt: "Open the Assets panel, click the gear on the image and add the alt text, then check the image element's settings use it.",
    heading: "Select the main title on the page and set its tag to H1 in the element settings. Use H2 for other titles.",
    redirects: "Go to Site settings, Publishing, 301 redirects, and add one for each broken address.",
    sharePreview: "Open the page settings (gear in the Pages panel) and fill in the Open Graph title, description and image.",
    language: "Go to Site settings, then Localization (or the general settings), and set the site language.",
    https: "Go to Site settings, Publishing, and turn on SSL in the advanced publishing options, then publish again.",
    viewport: "Webflow adds this for you. Check the mobile breakpoints in the Designer.",
    socialLinks: "Add link blocks with your profile addresses to the footer symbol so they appear on every page.",
    speed: "Compress images (Webflow can convert them to WebP), remove unused interactions and third-party scripts, and lazy-load images below the first screen.",
  },
  blogger: {
    pageSeo: "Go to Settings, Meta tags, and turn on Enable search description. Then add a Search description in each post's settings.",
    headCode: "Go to Theme, click the arrow next to Customise and choose Backup first. Then choose Edit HTML and paste the code just before </head>.",
    imageAlt: "In the post editor, click the image, choose Properties and fill in the alt text.",
    heading: "In the post editor, use the Heading style for the post's main title and Subheading for the rest.",
    redirects: "Go to Settings, Errors and redirects, Custom redirects, and add one for each broken address.",
    sharePreview: "Add the share-preview tags below through Theme, Edit HTML, just before </head>.",
    language: "Go to Settings, then Language and formatting, and check the blog language.",
    https: "Go to Settings, then HTTPS, and turn on HTTPS redirect.",
    viewport: "Use a mobile-friendly theme (Theme, then pick a current theme), then check the mobile view.",
    socialLinks: "Go to Layout, add a gadget (for example Link List or Follow by) and add your profile links.",
    speed: "Remove gadgets you no longer use and upload smaller images.",
  },
  google_sites: {
    pageSeo: "Google Sites lets you set the site and page names, but it has no field for a search description. If search matters a lot to you, ask your web person about moving to a builder that has one.",
    headCode: null,
    imageAlt: "Click the image, then More (three dots), then Alt text, and describe it.",
    heading: "Select the main title and choose Title or Heading from the text style menu; use Heading only once per page for the main title.",
    redirects: "Google Sites has no redirect tool: update or remove the links that point to missing pages.",
    sharePreview: "Google Sites does not let you set a share picture for each page.",
    language: "Google Sites sets the language from the site owner's account settings.",
    https: "Google Sites serves sites over https already. If you use your own domain, check it in Settings, Custom domains.",
    viewport: "Google Sites adds this for you.",
    socialLinks: "Insert, then Social links, and add your profile addresses.",
    speed: "Use fewer and smaller images and embeds on the home page.",
  },
  custom: {
    pageSeo: "Ask your web person to set the title and description in each page's <head>, as in the code below.",
    headCode: "Ask your web person to paste the code below into the <head> of every page (usually one shared header or layout file).",
    imageAlt: "Each image tag needs an alt attribute that says what the picture shows, as in the code below.",
    heading: "Each page should have exactly one <h1> for its main title; other titles use <h2> and below.",
    redirects: "Ask your web person to fix each broken link or add a permanent (301) redirect from the old address to the right page.",
    sharePreview: "Ask your web person to add the share-preview tags below to the <head> of the homepage.",
    language: "Ask your web person to set the lang attribute on the <html> tag, as below.",
    https: "Ask your hosting company to turn on a free SSL certificate (for example Let's Encrypt) and redirect every http address to https.",
    viewport: "Ask your web person to add the line below to the <head> of every page.",
    socialLinks: "Ask your web person to add links to your profiles in the footer, as below.",
    speed: "Ask your web person to compress images (WebP, under 200 KB each), lazy-load images below the first screen, and remove scripts the site no longer needs.",
  },
};

/** For JSON inside <script>: stop "</script>" and HTML comments from ending the block. */
const jsonForScript = (v: unknown) => JSON.stringify(v, null, 2).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function homeUrl(siteUrl: string): string {
  try { const u = new URL(siteUrl); return `${u.protocol}//${u.host}/`; } catch { return siteUrl; }
}

function organizationJsonLd(ctx: SnippetContext): string {
  const data: Record<string, unknown> = { "@context": "https://schema.org", "@type": "NGO", name: ctx.organizationName, url: homeUrl(ctx.siteUrl) };
  if (ctx.socialUrls.length) data.sameAs = ctx.socialUrls;
  return `<script type="application/ld+json">\n${jsonForScript(data)}\n</script>`;
}

/** Turns "axe-image-alt" into the fix it shares steps with. */
function baseId(id: string): string {
  const axe: Record<string, string> = { "axe-image-alt": "image-alt", "axe-html-has-lang": "page-lang" };
  return axe[id] ?? (id.startsWith("axe-") ? "axe" : id);
}

const headStep = (p: Places): string[] => (p.headCode ? [p.headCode] : ["This platform does not allow code in the page head, so this fix needs a builder that does, or a website your web person controls."]);

export function fixStepsFor(action: Action, platform: SitePlatform, ctx: SnippetContext): FixSteps {
  const p = PLACES[platform === "unknown" ? "custom" : platform];
  const org = attr(ctx.organizationName);
  const head = !!p.headCode;
  switch (baseId(action.id)) {
    case "structured-data":
      return { steps: [...headStep(p), "Then check it with Google's Rich Results Test (search for \"Rich Results Test\") using your homepage address."], ...(head ? { snippet: { label: "Paste into the head of every page", code: organizationJsonLd(ctx) } } : {}) };
    case "page-title":
      return { steps: [p.pageSeo, "Write a title under 60 characters that says what the page is about, then your organisation's name."], snippet: { label: "What a good title looks like in the page code", code: `<title>Our programmes | ${org}</title>` } };
    case "unique-title":
      return { steps: [p.pageSeo, "Give each listed page its own title, for example \"Donate | Name\" and \"About us | Name\"."] };
    case "meta-description":
      return { steps: [p.pageSeo, "Write one sentence of 120 to 155 characters that says what someone will find on the page."], snippet: { label: "What it looks like in the page code", code: `<meta name="description" content="How ${org} helps children read, and how you can support it.">` } };
    case "one-h1":
      return { steps: [p.heading], snippet: { label: "One main heading per page", code: "<h1>Our programmes</h1>\n<h2>Reading circles</h2>" } };
    case "thin-content":
      return { steps: ["Add at least 150 words to each listed page: what you do there, for whom, where, and one recent result with a date.", "Use short paragraphs and a heading for each part."] };
    case "page-lang":
      return { steps: [p.language], snippet: { label: "For a custom site: the first tag of each page", code: "<html lang=\"en\">" } };
    case "broken-links":
      return { steps: ["Open each page listed under Where and find the link.", "Change the link to the right page, or remove it.", p.redirects] };
    case "speed":
      return { steps: [p.speed, "Then run the free PageSpeed Insights test (search for \"PageSpeed Insights\") on your homepage to check."] };
    case "best-practices":
      return { steps: ["Run the free PageSpeed Insights test on your homepage and open the Best Practices section to see each warning.", "Fix pictures or scripts that load over http, and update the theme and plugins or apps the site uses."] };
    case "https":
      return { steps: [p.https, "Then open your website and check the address starts with https:// and shows a padlock."] };
    case "viewport":
      return { steps: [p.viewport], snippet: { label: "The line every page needs in its head", code: "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" } };
    case "image-alt":
      return { steps: [p.imageAlt, "Describe what the picture shows in under 125 characters, for example \"Children reading together at our Hyderabad centre\". Leave out \"image of\"."], snippet: { label: "For a custom site", code: `<img src="reading-circle.jpg" alt="Children reading together at our Hyderabad centre">` } };
    case "share-preview":
      return { steps: [p.sharePreview, "Use a picture of 1200 by 630 pixels. Check it by pasting your address into a WhatsApp chat to yourself."], ...(head || platform === "custom" ? { snippet: { label: "Share-preview tags for the homepage head", code: [
        `<meta property="og:title" content="${org}">`,
        `<meta property="og:description" content="One sentence about what ${org} does.">`,
        `<meta property="og:image" content="${attr(homeUrl(ctx.siteUrl))}share-image.jpg">`,
        `<meta property="og:url" content="${attr(homeUrl(ctx.siteUrl))}">`,
        "<meta name=\"twitter:card\" content=\"summary_large_image\">",
      ].join("\n") } } : {}) };
    case "social-links":
      return { steps: [p.socialLinks], snippet: { label: "For a custom site: footer links", code: "<a href=\"https://www.instagram.com/your-handle\" rel=\"me\">Instagram</a>\n<a href=\"https://www.linkedin.com/company/your-page\" rel=\"me\">LinkedIn</a>" } };
    case "social-broken":
      return { steps: ["Open your profile on the platform and copy its address from the browser.", `Replace the old link on your website. ${p.socialLinks}`] };
    default:
      return { steps: ["Search for the rule name below in the free axe or WAVE accessibility checker to see each place on the page.", "Ask your web person to fix each place, then run the checker again.", `Rule: ${action.title}`] };
  }
}

export function platformLabel(platform: SitePlatform): string {
  return PLATFORM_NAMES[platform];
}

/** Every action id buildActions can produce, apart from axe rules; used by tests to prove coverage. */
export const KNOWN_ACTION_IDS = ["structured-data", "page-title", "unique-title", "meta-description", "one-h1", "thin-content", "page-lang", "broken-links", "speed", "best-practices", "https", "viewport", "image-alt", "share-preview", "social-links", "social-broken"] as const;
