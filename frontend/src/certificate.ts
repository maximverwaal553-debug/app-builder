import dayjs from "dayjs";
import "dayjs/locale/nl";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

import { StaffDetail } from "@/src/api";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const MAX_SKILLS = 45;

// Standard emblem used when there is no company logo (or it is switched off): rosette with laurel and a cloche.
// Colors are pre-faded (primary green / terracotta blended ~12% with white), so no CSS opacity is needed.
const G = "#E4E9E5";
const T = "#F7ECE6";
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
  return `<svg class="watermark emblem" viewBox="0 0 400 400" width="400" height="400" xmlns="http://www.w3.org/2000/svg">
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
  </svg>`;
}


// Print-only colors: the PDF always uses the brand palette regardless of app theme.
// The page is a fixed 842×595 px box (A4 landscape in points, same as printToFileAsync below) with overflow hidden, so it is always one page.
// The logo arrives pre-faded from the backend (blended with white), so the watermark never relies on CSS opacity.
export type CertificateOptions = { name: string; date: Date; managerName: string };

export function certificateHtml(staff: StaffDetail, companyName: string, logoDataUri?: string | null, opts?: CertificateOptions) {
  const name = opts?.name || staff.name;
  // Only inline data: URIs (from our own backend) are allowed as logo source.
  const logo = logoDataUri && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logoDataUri) ? logoDataUri : null;
  const date = dayjs(opts?.date ?? staff.completed_at ?? undefined).locale("nl").format("D MMMM YYYY");
  const shown = staff.items.slice(0, MAX_SKILLS);
  const more = staff.items.length - shown.length;
  const skills = shown.map((i) => `<li>${esc(i.title)}</li>`).join("") + (more > 0 ? `<li><em>en nog ${more} onderdelen</em></li>` : "");
  const n = shown.length;
  const cols = n > 24 ? 4 : n > 8 ? 3 : 2;
  const size = n > 30 ? 8 : n > 18 ? 9 : 10.5;
  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8" />
<meta name="viewport" content="width=842, initial-scale=1" />
<style>
  @page { size: 842px 595px; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; width: 842px; height: 595px; overflow: hidden; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #1C1C1A; background: #F7F5F1; }
  .page { width: 842px; height: 595px; padding: 16px; overflow: hidden; page-break-after: avoid; break-after: avoid; }
  .frame { width: 100%; height: 100%; border: 3px solid #2E4F3B; padding: 5px; }
  .inner { position: relative; width: 100%; height: 100%; overflow: hidden; border: 1px solid #C26A3D; background: #FFFFFF; }
  .corner { position: absolute; width: 34px; height: 34px; border: 0 solid #C26A3D; }
  .tl { top: 8px; left: 8px; border-top-width: 3px; border-left-width: 3px; }
  .tr { top: 8px; right: 8px; border-top-width: 3px; border-right-width: 3px; }
  .bl { bottom: 8px; left: 8px; border-bottom-width: 3px; border-left-width: 3px; }
  .br { bottom: 8px; right: 8px; border-bottom-width: 3px; border-right-width: 3px; }
  /* Pre-faded logo, centered and contained (keeps aspect ratio). Painted first, so the content below is drawn on top of it. */
  .watermark { position: absolute; top: 0; right: 0; bottom: 0; left: 0; margin: auto; width: auto; height: auto; max-width: 460px; max-height: 420px; }
  .emblem { width: 400px; height: 400px; }
  .content { position: relative; width: 100%; height: 100%; padding: 24px 56px 12px; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .brand { font-family: Helvetica, Arial, sans-serif; letter-spacing: 4px; text-transform: uppercase; font-size: 12px; color: #2E4F3B; font-weight: bold; }
  h1 { font-size: 46px; line-height: 1; margin: 12px 0 2px; color: #2E4F3B; font-weight: normal; letter-spacing: 2px; }
  .sub { font-family: Helvetica, Arial, sans-serif; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; color: #C26A3D; margin: 0; }
  .rule { width: 220px; height: 2px; background: #C26A3D; margin: 12px auto; }
  .text { font-family: Helvetica, Arial, sans-serif; font-size: 13.5px; line-height: 1.45; margin: 0; max-width: 620px; color: #2B2B28; }
  .name { display: block; font-family: Georgia, 'Times New Roman', serif; font-size: 30px; font-style: italic; color: #1C1C1A; margin: 4px 0 6px; }
  .skills { flex: 1; min-height: 0; width: 100%; overflow: hidden; margin-top: 12px; }
  .skills h2 { font-family: Helvetica, Arial, sans-serif; font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: #6B6B66; margin: 0 0 6px; font-weight: bold; }
  ul { font-family: Helvetica, Arial, sans-serif; font-size: ${size}px; line-height: 1.35; color: #3A3A36; columns: ${cols}; column-gap: 24px; text-align: left; margin: 0 auto; padding-left: 14px; max-width: 680px; }
  li { margin: 0 0 2px; break-inside: avoid; -webkit-column-break-inside: avoid; }
  .footer { width: 100%; display: flex; justify-content: space-between; align-items: flex-end; font-family: Helvetica, Arial, sans-serif; font-size: 11px; margin-top: 8px; }
  .sig { width: 230px; text-align: center; }
  .space { height: 46px; }
  .line { border-top: 1px solid #1C1C1A; padding-top: 4px; color: #6B6B66; }
  .who { font-size: 12px; color: #1C1C1A; font-weight: bold; min-height: 15px; margin-top: 2px; }
  .made { font-family: Helvetica, Arial, sans-serif; font-size: 8px; letter-spacing: 1px; color: #8FA596; margin-top: 8px; }
  .seal { width: 64px; height: 64px; border-radius: 32px; background: #2E4F3B; color: #FFFFFF; border: 3px solid #C26A3D; font-size: 28px; line-height: 58px; text-align: center; margin-bottom: 6px; }
</style></head><body><div class="page"><div class="frame"><div class="inner">
  ${logo ? `<img class="watermark" src="${logo}" alt="" />` : standardEmblem()}
  <div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>
  <div class="content">
    <div class="brand">${esc(companyName)}</div>
    <h1>Certificaat</h1>
    <p class="sub">van vakbekwaamheid</p>
    <div class="rule"></div>
    <p class="text">Hierbij verklaren wij dat
      <span class="name">${esc(name)}</span>
      de opleiding <strong>${esc(staff.department.name)}</strong> bij <strong>${esc(companyName)}</strong> met succes heeft afgerond op <strong>${esc(date)}</strong>.</p>
    <div class="skills"><h2>Behaalde vaardigheden</h2><ul>${skills}</ul></div>
    <div class="footer">
      <div class="sig"><div class="space"></div><div class="line">Handtekening leidinggevende</div><div class="who">${esc(opts?.managerName ?? "")}</div></div>
      <div class="seal">&#10003;</div>
      <div class="sig"><div class="space"></div><div class="line">Handtekening medewerker</div><div class="who">${esc(name)}</div></div>
    </div>
    <div class="made">Gemaakt met Horeca Checklijst</div>
  </div>
</div></div></div></body></html>`;
}

export async function shareCertificate(staff: StaffDetail, companyName: string, logoDataUri: string | null, opts: CertificateOptions) {
  const html = certificateHtml(staff, companyName, logoDataUri, opts);
  if (Platform.OS === "web") {
    // expo-print on web ignores html and prints the current page, so print the certificate from an iframe.
    const frame = document.createElement("iframe");
    frame.style.position = "fixed";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    document.body.appendChild(frame);
    const doc = frame.contentWindow!.document;
    doc.open();
    doc.write(html);
    doc.close();
    await new Promise((r) => setTimeout(r, 300));
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1000);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595, margins: { left: 0, top: 0, right: 0, bottom: 0 } });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: `Certificaat ${opts.name}` });
  } else {
    await Print.printAsync({ uri });
  }
}
