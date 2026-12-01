import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, ExternalLink, Smartphone } from "lucide-react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";

interface QrShareModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  title: string;
}

export function QrShareModal({ open, onOpenChange, slug, title }: QrShareModalProps) {
  const { tr } = useStudioLocale();
  const lanBaseUrl = useAuthStore((s) => s.lanBaseUrl);
  const [baseOrigin, setBaseOrigin] = useState(() =>
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000",
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open && typeof window !== "undefined") {
      const isLoopback =
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1";
      setBaseOrigin(isLoopback && lanBaseUrl ? lanBaseUrl : window.location.origin);
      setCopied(false);
    }
  }, [open, slug, lanBaseUrl]);

  const cleanBase = baseOrigin.trim().replace(/\/+$/, "");
  const shareUrl = `${cleanBase}/read/${slug}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // fallback ignore
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr("Открыть на телефоне", "Open on Smartphone")}
        description={tr(
          `Сканируйте QR-код на смартфоне, чтобы проверить «${title}» в живом ридере`,
          `Scan this QR code on your smartphone to open “${title}” in the live reader`,
        )}
      >
        <div className="flex flex-col items-center gap-4">
          <div className="rounded-2xl bg-white p-4 shadow-inner">
            <QRCodeSVG value={shareUrl} size={208} level="M" includeMargin={false} />
          </div>

          <div className="w-full space-y-2">
            <label className="block text-xs font-medium text-[var(--koma-text-muted)]">
              {tr(
                "Базовый адрес для телефона (например, локальный Wi-Fi IP `http://192.168.1.x:3000` или прод-URL)",
                "Base URL for mobile (e.g., local Wi-Fi IP `http://192.168.1.x:3000` or public URL)",
              )}
            </label>
            <input
              type="text"
              value={baseOrigin}
              onChange={(e) => setBaseOrigin(e.target.value)}
              className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs font-mono-tech text-[var(--koma-text)] focus:outline-none focus:ring-2 focus:ring-[var(--koma-ring)]"
            />
            <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/60 px-3 py-2 text-xs font-mono-tech break-all text-[var(--koma-text-muted)]">
              {shareUrl}
            </div>
          </div>

          <div className="flex w-full flex-wrap gap-2 pt-1">
            <Button variant="secondary" className="flex-1" onClick={handleCopy}>
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copied
                ? tr("Скопировано", "Copied")
                : tr("Копировать URL", "Copy URL")}
            </Button>
            <Link
              to={`/read/${slug}`}
              onClick={() => onOpenChange(false)}
              className="flex-1"
            >
              <Button variant="primary" className="w-full">
                <Smartphone className="h-4 w-4" />
                {tr("Открыть здесь", "Open Here")}
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
