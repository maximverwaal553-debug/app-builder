import dayjs from "dayjs";
import "dayjs/locale/nl";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

import { StaffDetail } from "@/src/api";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Print-only colors: the PDF always uses the brand palette regardless of app theme.
export function certificateHtml(staff: StaffDetail, companyName: string, logoDataUri?: string | null) {
  // Only inline data: URIs (from our own backend) are allowed as logo source.
  const logo = logoDataUri && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logoDataUri) ? logoDataUri : null;
  const date = dayjs(staff.completed_at ?? undefined).locale("nl").format("D MMMM YYYY");
  const skills = staff.items.map((i) => `<li>${esc(i.title)}</li>`).join("");
  const compact = staff.items.length > 14;
  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Georgia, 'Times New Roman', serif; color: #1C1C1A; background: #F7F5F1; }
  .page { width: 297mm; height: 210mm; padding: 12mm; }
  .frame { height: 100%; border: 3px solid #2E4F3B; border-radius: 6mm; padding: 4mm; }
  .inner { position: relative; overflow: hidden; height: 100%; border: 1px solid #C26A3D; border-radius: 4mm; background: #FFFFFF; }
  .content { position: relative; z-index: 1; height: 100%; padding: 10mm 16mm; display: flex; flex-direction: column; align-items: center; text-align: center; }
  /* Company logo as a large, faded watermark behind the content (keeps aspect ratio; PNG transparency and photos both work). */
  .watermark { position: absolute; z-index: 0; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 150mm; height: 140mm; object-fit: contain; opacity: 0.1; pointer-events: none; }
  .brand { font-family: Helvetica, Arial, sans-serif; letter-spacing: 4px; text-transform: uppercase; font-size: 11pt; color: #2E4F3B; font-weight: bold; }
  h1 { font-size: 40pt; margin: 6mm 0 2mm; color: #2E4F3B; font-weight: normal; letter-spacing: 1px; }
  .sub { font-family: Helvetica, Arial, sans-serif; font-size: 12pt; color: #6B6B66; margin: 0; }
  .name { font-size: 32pt; margin: 6mm 0 1mm; font-style: italic; }
  .rule { width: 90mm; height: 2px; background: #C26A3D; margin: 2mm auto 4mm; }
  .text { font-family: Helvetica, Arial, sans-serif; font-size: 12.5pt; line-height: 1.5; margin: 0 0 3mm; max-width: 200mm; }
  ul { font-family: Helvetica, Arial, sans-serif; font-size: ${compact ? "8.5pt" : "10pt"}; color: #3A3A36; columns: ${compact ? 3 : 2}; column-gap: 10mm; text-align: left; margin: 2mm 0 0; padding-left: 5mm; max-width: 230mm; }
  li { margin: 0 0 1mm; break-inside: avoid; }
  .footer { margin-top: auto; width: 100%; display: flex; justify-content: space-between; align-items: flex-end; font-family: Helvetica, Arial, sans-serif; font-size: 10.5pt; }
  .sig { width: 70mm; border-top: 1px solid #1C1C1A; padding-top: 2mm; text-align: center; }
  .seal { width: 26mm; height: 26mm; border-radius: 50%; background: #2E4F3B; color: #FFFFFF; display: flex; align-items: center; justify-content: center; font-size: 22pt; border: 3px solid #C26A3D; }
</style></head><body><div class="page"><div class="frame"><div class="inner">
  ${logo ? `<img class="watermark" src="${logo}" alt="" />` : ""}
  <div class="content">
  <div class="brand">${esc(companyName)}</div>
  <h1>Certificaat</h1>
  <p class="sub">van vakbekwaamheid</p>
  <div class="name">${esc(staff.name)}</div>
  <div class="rule"></div>
  <p class="text">heeft met succes alle ${staff.total} onderdelen van de opleiding <strong>${esc(staff.department.name)}</strong> afgerond en is volledig ingewerkt.</p>
  <ul>${skills}</ul>
  <div class="footer">
    <div class="sig">${esc(date)}<br/><span style="color:#6B6B66">Datum afronding</span></div>
    <div class="seal">&#10003;</div>
    <div class="sig">${esc(companyName)}<br/><span style="color:#6B6B66">Manager</span></div>
  </div>
  </div>
</div></div></div></body></html>`;
}

export async function shareCertificate(staff: StaffDetail, companyName: string, logoDataUri?: string | null) {
  const html = certificateHtml(staff, companyName, logoDataUri);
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
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: `Certificaat ${staff.name}` });
  } else {
    await Print.printAsync({ uri });
  }
}
