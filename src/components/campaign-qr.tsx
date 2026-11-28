import { Download } from "lucide-react";
import { QrActions } from "@/components/qr-actions";
import { safePublicUrl } from "@/lib/campaign-ui/labels";
import { buildQrMatrix, QR_QUIET_ZONE, qrSvgMarkup } from "@/lib/campaign-ui/qr";

/** QR Code da página pública. A URL vem do servidor; a interface só aceita http(s). */
export function CampaignQr({ url, title }: { url: string; title: string }) {
  const safe = safePublicUrl(url);
  if (!safe) return <p className="notice" role="alert">Endereço público indisponível. Não é possível gerar o QR Code.</p>;
  const matrix = buildQrMatrix(safe);
  const total = matrix.size + QR_QUIET_ZONE * 2;
  const download = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvgMarkup(matrix))}`;

  return <div className="qr-card print-area">
    <svg className="qr-code" viewBox={`0 0 ${total} ${total}`} shapeRendering="crispEdges" role="img"
      aria-label={`QR Code da campanha ${title}`}>
      <rect width={total} height={total} fill="#ffffff" />
      <path transform={`translate(${QR_QUIET_ZONE} ${QR_QUIET_ZONE})`} fill="#160f12" d={matrix.path} />
    </svg>
    <div className="qr-print-caption">
      <p className="font-semibold">{title}</p>
      <p className="text-sm">Aponte a câmera do celular para ver a campanha.</p>
    </div>
    <p className="qr-url callout w-full flex-col gap-1! text-start text-sm wrap-break-word"><span className="muted text-xs font-semibold">Link público</span><span>{safe}</span></p>
    <div className="no-print flex flex-wrap justify-center gap-3">
      <QrActions url={safe} />
      <a className="button-secondary" href={download} download="qr-campanha.svg">
        <Download size={17} aria-hidden /> Baixar SVG
      </a>
    </div>
  </div>;
}
