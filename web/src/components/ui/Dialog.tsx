import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useLocaleStore } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("pr-8 space-y-1", className)} {...props} />;
}

export function DialogTitle({
  className,
  ...props
}: DialogPrimitive.DialogTitleProps) {
  return (
    <DialogPrimitive.Title
      className={cn("font-display text-2xl font-bold tracking-tight", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: DialogPrimitive.DialogDescriptionProps) {
  return (
    <DialogPrimitive.Description
      className={cn("text-xs text-[var(--koma-text-muted)] leading-relaxed", className)}
      {...props}
    />
  );
}

export function DialogContent({
  className,
  children,
  title,
  description,
  ...props
}: DialogPrimitive.DialogContentProps & {
  title?: string;
  description?: string;
}) {
  const isEn = useLocaleStore((s) => s.locale === "en");
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] transition-opacity" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[3px] border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 sm:p-6 text-[var(--koma-text)] shadow-2xl focus:outline-none max-h-[90dvh] overflow-y-auto",
          className,
        )}
        {...props}
      >
        {(title || description) && (
          <div className="mb-4 pr-8 space-y-1">
            {title && (
              <DialogPrimitive.Title className="font-display text-2xl font-bold tracking-tight">
                {title}
              </DialogPrimitive.Title>
            )}
            {description && (
              <DialogPrimitive.Description className="text-xs text-[var(--koma-text-muted)] leading-relaxed">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
        )}
        {children}
        <DialogPrimitive.Close
          aria-label={isEn ? "Close" : "Закрыть"}
          className="absolute right-4 top-4 p-1.5 text-[var(--koma-text-muted)] hover:bg-[var(--koma-surface-elevated)] hover:text-[var(--koma-text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
