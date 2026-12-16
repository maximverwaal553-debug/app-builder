import dayjs from "dayjs";
import "dayjs/locale/nl";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { NativeModules, Platform, TurboModuleRegistry } from "react-native";

import { StaffDetail } from "@/src/api";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const MAX_SKILLS = 45;

// Standard emblem used when there is no company logo (or it is switched off): rosette with laurel and a cloche.
// Colors are pre-faded (primary green / terracotta blended ~12% with white), so no CSS opacity is needed.
const G = "#E4E9E5";
const T = "#F7ECE6";
const G2 = "#EEF2EF";
function standardEmblem() {
  const scallops = Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * Math.PI * 2;
    return `<circle cx="${(200 + Math.cos(a) * 178).toFixed(1)}" cy="${(200 + Math.sin(a) * 178).toFixed(1)}" r="16" fill="${G}" />`;
  }).join("");
  // Laurel: leaves along the ring, left arc 120°–240° and right arc -60°–60°, each leaf aligned to the ring.
  const leaves = (from: number, tilt: number) =>
    Array.from({ length: 8 }, (_, i) => {
      const deg = from + i * 17;
      const t = (deg * Math.PI) / 180;
      const x = (200 + Math.cos(t) * 122).toFixed(1);
      const y = (200 + Math.sin(t) * 122).toFixed(1);
      return `<ellipse cx="${x}" cy="${y}" rx="8" ry="19" transform="rotate(${deg + tilt} ${x} ${y})" fill="${G}" />`;
    }).join("");
  // Full-page standard background: a faint lattice of small rosettes with the large emblem in the middle.
  return `<svg class="watermark" viewBox="0 0 800 552" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="lattice" width="56" height="56" patternUnits="userSpaceOnUse">
        <circle cx="28" cy="28" r="9" fill="none" stroke="${G2}" stroke-width="2" />
        <circle cx="28" cy="28" r="2.5" fill="${G2}" />
        <circle cx="0" cy="0" r="2" fill="${G2}" /><circle cx="56" cy="0" r="2" fill="${G2}" />
        <circle cx="0" cy="56" r="2" fill="${G2}" /><circle cx="56" cy="56" r="2" fill="${G2}" />
      </pattern>
    </defs>
    <rect width="800" height="552" fill="url(#lattice)" />
    <g transform="translate(160 36) scale(1.2)">
    ${scallops}
    <circle cx="200" cy="200" r="170" fill="#FFFFFF" />
    <circle cx="200" cy="200" r="160" fill="none" stroke="${G}" stroke-width="6" />
    <circle cx="200" cy="200" r="146" fill="none" stroke="${T}" stroke-width="2" />
    ${leaves(121, 25)}${leaves(-60, -25)}
    <path d="M120 238 H280 V252 H120 Z" fill="${G}" />
    <path d="M132 234 C132 186 162 158 200 158 C238 158 268 186 268 234 Z" fill="${G}" />
    <circle cx="200" cy="148" r="11" fill="${G}" />
    <path d="M168 205 L190 226 L234 182" fill="none" stroke="#FFFFFF" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M150 290 H250" stroke="${T}" stroke-width="4" stroke-linecap="round" />
    </g>
  </svg>`;
}


// Print-only colors: the PDF always uses the brand palette regardless of app theme.
// The page is a fixed 842×595 px box (A4 landscape in points, same as printToFileAsync below) with overflow hidden, so it is always one page.
// The logo arrives pre-faded from the backend (blended with white), so the watermark never relies on CSS opacity.
export type CertificateOptions = { name: string; date: Date; managerName: string };

export function certificateHtml(
  staff: StaffDetail,
  companyName: string,
  logoDataUri?: string | null,
  opts?: CertificateOptions,
  webToolbar = false,
) {
  const name = opts?.name || staff.name;
  // Only inline data: URIs (from our own backend) are allowed as logo source.
  const logo = logoDataUri && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logoDataUri) ? logoDataUri : null;
  const date = dayjs(opts?.date ?? staff.completed_at ?? undefined).locale("nl").format("D MMMM YYYY");
  const shown = staff.items.slice(0, MAX_SKILLS);
  const more = staff.items.length - shown.length;
  const n = shown.length;
  // Up to 16 skills: centred columns. More: one centred flowing paragraph so everything still fits on the page.
  const flow = n > 16;
  const skills = shown.map((i) => `<li><span class="tick">&#10003;</span>&nbsp;${esc(i.title)}</li>`).join("") + (more > 0 ? `<li><em>en nog ${more} onderdelen</em></li>` : "");
  const cols = n > 8 ? 3 : 2;
  const chars = shown.reduce((sum, i) => sum + i.title.length + 4, 0);
  const size = flow ? (chars < 800 ? 9.5 : chars < 1150 ? 8.5 : chars < 1500 ? 7.5 : 6.5) : n > 12 ? 9.5 : 10.5;
  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8" />
<meta name="viewport" content="width=842, initial-scale=1" />
<style>
  @page { size: 842px 595px; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #1C1C1A; background: #F7F5F1; }
  @media print {
    html, body { width: 842px; height: 595px; overflow: hidden; }
    .toolbar { display: none !important; }
  }
  @media screen {
    body.web { background: #E9E6E0; min-width: 890px; padding: 0 0 24px; }
    body.web .page { margin: 0 auto; box-shadow: 0 6px 24px rgba(0,0,0,0.15); background: #F7F5F1; }
  }
  .toolbar { display: flex; align-items: center; justify-content: center; gap: 16px; padding: 16px; font-family: Helvetica, Arial, sans-serif; color: #1C1C1A; font-size: 14px; }
  .toolbar button { font: bold 15px Helvetica, Arial, sans-serif; color: #FFFFFF; background: #2E4F3B; border: 0; border-radius: 10px; padding: 12px 20px; cursor: pointer; }
  .page { width: 842px; height: 595px; padding: 16px; overflow: hidden; page-break-after: avoid; break-after: avoid; }
  .frame { width: 100%; height: 100%; border: 3px solid #2E4F3B; padding: 5px; }
  .inner { position: relative; width: 100%; height: 100%; overflow: hidden; border: 1px solid #C26A3D; background: #FFFFFF; }
  .corner { position: absolute; width: 34px; height: 34px; border: 0 solid #C26A3D; }
  .tl { top: 8px; left: 8px; border-top-width: 3px; border-left-width: 3px; }
  .tr { top: 8px; right: 8px; border-top-width: 3px; border-right-width: 3px; }
  .bl { bottom: 8px; left: 8px; border-bottom-width: 3px; border-left-width: 3px; }
  .br { bottom: 8px; right: 8px; border-bottom-width: 3px; border-right-width: 3px; }
  /* Pre-faded logo / standard pattern covering the whole page (cropped if needed). Painted first, so the content is drawn on top. */
  .watermark { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
  .content { position: relative; width: 100%; height: 100%; padding: 22px 56px 10px; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .middle { flex: 1; min-height: 0; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; }
  .text { margin-left: auto !important; margin-right: auto !important; }
  .brand { font-family: Helvetica, Arial, sans-serif; letter-spacing: 4px; text-transform: uppercase; font-size: 12px; color: #2E4F3B; font-weight: bold; }
  h1 { font-size: 44px; line-height: 1; margin: 8px 0 2px; color: #2E4F3B; font-weight: normal; letter-spacing: 2px; }
  .sub { font-family: Helvetica, Arial, sans-serif; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; color: #C26A3D; margin: 0; }
  .dept { font-family: Helvetica, Arial, sans-serif; font-size: 15px; color: #2E4F3B; margin-top: 10px; padding: 5px 18px; border: 1.5px solid #2E4F3B; border-radius: 999px; background: #FFFFFF; }
  .rule { width: 220px; height: 2px; background: #C26A3D; margin: 10px auto; }
  .text { font-family: Helvetica, Arial, sans-serif; font-size: 13.5px; line-height: 1.45; margin: 0; max-width: 620px; color: #2B2B28; }
  .name { display: block; font-family: Georgia, 'Times New Roman', serif; font-size: 30px; font-style: italic; color: #1C1C1A; margin: 4px 0 6px; }
  .skills { width: 100%; overflow: hidden; margin-top: 12px; }
  .skills h2 { font-family: Helvetica, Arial, sans-serif; font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: #6B6B66; margin: 0 0 6px; font-weight: bold; }
  ul { font-family: Helvetica, Arial, sans-serif; font-size: ${size}px; line-height: 1.35; color: #3A3A36; columns: ${cols}; column-gap: 24px; text-align: center; margin: 0 auto; padding: 0; list-style: none; max-width: 690px; }
  li { margin: 0 0 3px; break-inside: avoid; -webkit-column-break-inside: avoid; }
  .tick { color: #2E4F3B; font-weight: bold; }
  ul.flow { columns: auto; max-width: 720px; line-height: 1.5; }
  ul.flow li { display: inline; margin: 0 6px; white-space: normal; }
  ul.flow { line-height: 1.45; }
  .footer { width: 100%; display: flex; justify-content: center; gap: 36px; align-items: center; font-family: Helvetica, Arial, sans-serif; font-size: 11px; margin-top: 10px; }
  .sig { width: 250px; text-align: center; }
  .box { height: 66px; border: 1.5px solid #8FA596; border-radius: 6px; background: #FFFFFF; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 8px; }
  .guide { font-family: Georgia, 'Times New Roman', serif; font-style: italic; font-size: 15px; color: #D3D8D4; }
  .label { color: #6B6B66; margin-top: 5px; letter-spacing: 0.5px; }
  .made { font-family: Helvetica, Arial, sans-serif; font-size: 8px; letter-spacing: 1px; color: #8FA596; margin-top: 8px; }
  .seal { width: 60px; height: 60px; border-radius: 30px; background: #2E4F3B; color: #FFFFFF; border: 3px solid #C26A3D; font-size: 26px; line-height: 54px; text-align: center; margin-bottom: 18px; flex-shrink: 0; }
</style></head><body${webToolbar ? ' class="web"' : ""}>${
    webToolbar
      ? `<div class="toolbar"><span>Kies bij het afdrukken “Opslaan als PDF” en liggend (landscape).</span><button type="button" onclick="window.print()">Afdrukken of opslaan als PDF</button></div>`
      : ""
  }<div class="page"><div class="frame"><div class="inner">
  ${logo ? `<img class="watermark" src="${logo}" alt="" />` : standardEmblem()}
  <div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>
  <div class="content">
    <div class="brand">${esc(companyName)}</div>
    <h1>Certificaat</h1>
    <p class="sub">van vakbekwaamheid</p>
    <div class="dept">Onderdeel: <strong>${esc(staff.department.name)}</strong></div>
    <div class="rule"></div>
    <div class="middle">
    <p class="text">Hierbij verklaren wij dat
      <span class="name">${esc(name)}</span>
      bij <strong>${esc(companyName)}</strong> alle vaardigheden met succes heeft afgerond op <strong>${esc(date)}</strong>.</p>
    <div class="skills"><h2>Behaalde vaardigheden</h2><ul${flow ? ' class="flow"' : ""}>${skills}</ul></div>
    </div>
    <div class="footer">
      <div class="sig"><div class="box"><span class="guide">${esc(opts?.managerName ?? "")}</span></div><div class="label">Handtekening leidinggevende</div></div>
      <div class="seal">&#10003;</div>
      <div class="sig"><div class="box"><span class="guide">${esc(name)}</span></div><div class="label">Handtekening medewerker</div></div>
    </div>
    <div class="made">Gemaakt met Horeca Checklijst</div>
  </div>
</div></div></div></body></html>`;
}

/** Web only: open the tab synchronously inside the tap, so popup blockers allow it. The content is written once ready. */
export function openCertificateWindow(): Window | null {
  if (Platform.OS !== "web") return null;
  const win = window.open("", "_blank");
  if (win) {
    win.document.write("<p style='font-family:Helvetica,Arial,sans-serif;padding:24px'>Certificaat wordt gemaakt…</p>");
  }
  return win;
}

/**
 * Native: renders the PDF and returns its file uri.
 * Web: shows the certificate as its own page in a new tab (or a fallback iframe), waits until the logo has loaded and then
 * opens the print dialog ("Opslaan als PDF"). Returns null.
 */
export async function createCertificatePdf(
  staff: StaffDetail,
  companyName: string,
  logoDataUri: string | null,
  opts: CertificateOptions,
  webWindow?: Window | null,
) {
  if (Platform.OS === "web") {
    const html = certificateHtml(staff, companyName, logoDataUri, opts, true);
    let win = webWindow && !webWindow.closed ? webWindow : null;
    let frame: HTMLIFrameElement | null = null;
    if (!win) {
      // Popup blocked: print from a full-size hidden iframe that stays until printing has finished.
      frame = document.createElement("iframe");
      Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: "900px", height: "700px", border: "0" });
      document.body.appendChild(frame);
      win = frame.contentWindow!;
    }
    const doc = win.document;
    doc.open();
    doc.write(html);
    doc.close();
    await Promise.all(
      Array.from(doc.images).map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; }))),
    );
    await (doc as any).fonts?.ready;
    await new Promise((r) => setTimeout(r, 200));
    win.focus();
    if (frame) {
      const f = frame;
      win.addEventListener("afterprint", () => setTimeout(() => f.remove(), 500));
      setTimeout(() => f.remove(), 120000);
    }
    win.print();
    return null;
  }
  const html = certificateHtml(staff, companyName, logoDataUri, opts);
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595, margins: { left: 0, top: 0, right: 0, bottom: 0 } });
  return uri;
}

export async function shareCertificateFile(uri: string, name: string) {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: `Certificaat ${name}` });
  } else {
    await Print.printAsync({ uri });
  }
}

// react-native-share is only present in real (EAS) builds, not in Expo Go; load it lazily so Expo Go keeps working.
function androidShareModule(): any | null {
  if (Platform.OS !== "android") return null;
  if (!(TurboModuleRegistry.get("RNShare") ?? NativeModules.RNShare)) return null;
  return require("react-native-share").default;
}

/**
 * Android build: sends the PDF straight to WhatsApp (or WhatsApp Business) when installed.
 * iOS / Expo Go: iOS cannot target one app, so the share sheet opens with the PDF and WhatsApp can be picked there.
 * Returns "whatsapp" when handed to WhatsApp directly, "not_installed" or "sheet" when the share sheet was used.
 */
export async function shareCertificateWhatsApp(uri: string, name: string, notify: (msg: string) => void): Promise<"whatsapp" | "not_installed" | "sheet"> {
  const RNShare = androidShareModule();
  if (RNShare) {
    const targets: [string, string][] = [
      ["com.whatsapp", RNShare.Social.WHATSAPP],
      ["com.whatsapp.w4b", RNShare.Social.WHATSAPPBUSINESS],
    ];
    for (const [pkg, social] of targets) {
      const res = await RNShare.isPackageInstalled(pkg).catch(() => ({ isInstalled: false }));
      if (res?.isInstalled) {
        await RNShare.shareSingle({ social, url: uri, type: "application/pdf", filename: `Certificaat ${name}`, failOnCancel: false });
        return "whatsapp";
      }
    }
    notify("WhatsApp is niet gevonden op deze telefoon. Kies een andere app om te delen.");
    await shareCertificateFile(uri, name);
    return "not_installed";
  }
  await shareCertificateFile(uri, name);
  return "sheet";
}
