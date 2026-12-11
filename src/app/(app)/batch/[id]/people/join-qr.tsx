import QRCode from "qrcode";

/** A QR code for the batch join link, drawn on the server as SVG (no images to download). */
export async function JoinQr({ url }: { url: string }) {
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, width: 180, color: { dark: "#003c43", light: "#ffffff" } });
  return (
    <figure style={{ margin: 0 }}>
      <div style={{ width: 180 }} aria-label="QR code for the join link" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption className="small muted">Students can scan this with their phone camera.</figcaption>
    </figure>
  );
}
