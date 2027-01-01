import { useMutation } from "@tanstack/react-query";
import { Copy, Download, Eye, ImageUp, Maximize2, Upload } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { ErrorMessage } from "@/components/app/Feedback";
import { FilterTabs } from "@/components/app/FilterTabs";
import { QueryView } from "@/components/app/QueryView";
import { Section } from "@/components/app/Section";
import { StatusBadge } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomInvoice } from "@/features/print/CustomInvoice";
import { tryDraw } from "@/features/print/draw";
import { SHEET } from "@/features/print/Paper";
import { PROMPT } from "@/features/print/prompt";
import { SAMPLES } from "@/features/print/sample";
import { StandardInvoice } from "@/features/print/StandardInvoice";
import { checkTemplate, MAX_DESIGN } from "@/features/print/template";
import { api, saveFile } from "@/lib/api";
import { showDate } from "@/lib/dates";
import { shrinkPicture } from "@/lib/pictures";
import { useBranding, useShop } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Branding, Shop } from "@/lib/types";
import { cn } from "@/lib/utils";

type DesignFile = { name: string; html: string };

/** A button that lets the user pick one file. */
function PickFile({ label, accept, onPick, children, ...button }: { label: string; accept: string; onPick: (file: File) => void; children: ReactNode } & Pick<ComponentProps<typeof Button>, "variant" | "disabled">) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button {...button} onClick={() => input.current?.click()}>
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        aria-label={label}
        accept={accept}
        className="hidden"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // Picking the same file again, after changing it, must count too.
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
    </>
  );
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("It could not be copied. Try again.");
  }
}

function LogoPart({ logo }: { logo: string | null }) {
  const [problem, setProblem] = useState("");
  const save = useMutation({
    mutationFn: (next: string | null) => api.put<Branding>("/shop/logo", { logo: next }),
    meta: { errors: "toast" },
    onSuccess: (_saved, next) => toast.success(next ? "Logo saved." : "Logo removed."),
  });
  const pick = async (file: File) => {
    setProblem("");
    const picture = await shrinkPicture(file).catch(() => null);
    if (picture) save.mutate(picture);
    else setProblem("That file could not be used as a logo. Choose a PNG, JPG or SVG picture.");
  };
  return (
    <div className="grid gap-3">
      <h3 className="font-medium">Logo</h3>
      <ErrorMessage className="mb-0">{problem}</ErrorMessage>
      <div className="flex flex-wrap items-center gap-3">
        {logo && <img src={logo} alt="Your logo" className="h-14 max-w-40 rounded-md border bg-white object-contain p-1.5" />}
        <PickFile label="Logo file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onPick={(file) => void pick(file)} variant="outline" disabled={save.isPending}>
          <ImageUp aria-hidden /> {logo ? "Change logo" : "Upload logo"}
        </PickFile>
        {logo && (
          <Button variant="ghost" onClick={() => save.mutate(null)} disabled={save.isPending}>
            Remove logo
          </Button>
        )}
      </div>
      <p className="text-muted-foreground">Shown on invoices and printed reports.</p>
    </div>
  );
}

/** An invented invoice, in the shop's own design or, without one, in the standard design. */
function useSample(html: string | null, shop: Shop, logo: string | null) {
  const [shown, setShown] = useState(SAMPLES[0]!.value);
  const { view } = SAMPLES.find(({ value }) => value === shown) ?? SAMPLES[0]!;
  const drawn = useMemo(() => (html === null ? null : tryDraw(html, view, shop, logo)), [html, view, shop, logo]);
  return {
    works: html === null || drawn !== null,
    tabs: <FilterTabs label="Example invoice" options={SAMPLES} value={shown} onChange={setShown} />,
    label: SAMPLES.find(({ value }) => value === shown)?.label ?? "",
    sheet: (
      <div className={cn(SHEET, "min-h-[297mm] w-[210mm]")}>{drawn ? <CustomInvoice drawn={drawn} className="p-[14mm]" /> : <StandardInvoice view={view} shop={shop} logo={logo} />}</div>
    ),
  };
}

/** `onUse` is there when the design is not in use yet. */
function PreviewDialog({ file, shop, logo, onClose, onUse, busy = false }: { file: DesignFile | null; shop: Shop; logo: string | null; onClose: () => void; onUse?: (() => void) | undefined; busy?: boolean }) {
  const { works, tabs, sheet } = useSample(file?.html ?? null, shop, logo);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[calc(210mm+5rem)]">
        <DialogHeader>
          <DialogTitle>Preview of {file ? file.name : "the standard design"}</DialogTitle>
          <DialogDescription>{`The customers and amounts are made up.${onUse ? " Check all three before you use the design." : ""}`}</DialogDescription>
        </DialogHeader>
        {tabs}
        {works ? (
          <div className="max-h-[60svh] overflow-auto rounded-lg border bg-muted p-4" tabIndex={0} role="region" aria-label="Example invoice">
            <div className="mx-auto w-[210mm] shadow-md">{sheet}</div>
          </div>
        ) : (
          <ErrorMessage className="mb-0">This design no longer works. Upload it again to see what is wrong.</ErrorMessage>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {onUse ? "Cancel" : "Close"}
          </Button>
          {onUse && (
            <Button onClick={onUse} disabled={busy || !works}>
              {busy ? "Saving…" : "Use this design"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A4 at 96 dots per inch. */
const SHEET_WIDTH = (210 / 25.4) * 96;

/** A small page with the design that is in use now. */
function CurrentPreview({ branding: { logo, design }, shop }: { branding: Branding; shop: Shop }) {
  const active = design?.active ? design : null;
  const { works, tabs, sheet, label } = useSample(active?.html ?? null, shop, logo);
  const [larger, setLarger] = useState(false);
  const [scale, setScale] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return;
    const fit = () => setScale(element.clientWidth / SHEET_WIDTH);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="grid gap-3">
      <h3 className="font-medium">Preview</h3>
      {!works && <ErrorMessage className="mb-0">Your design no longer works, so invoices use the standard design. Upload it again to see what is wrong.</ErrorMessage>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {tabs}
        <Button variant="outline" size="sm" onClick={() => setLarger(true)}>
          <Maximize2 aria-hidden /> View larger
        </Button>
      </div>
      <div className="rounded-lg border bg-muted p-4">
        <div ref={page} role="img" aria-label={`${label} in ${active && works ? "your design" : "the standard design"}`} className="relative mx-auto aspect-[210/297] w-full max-w-md overflow-hidden bg-white shadow-md">
          <div aria-hidden className="absolute top-0 left-0 origin-top-left" style={{ transform: `scale(${scale})` }}>
            {sheet}
          </div>
        </div>
      </div>
      <p className="text-muted-foreground">The customers and amounts are made up.</p>
      {larger && <PreviewDialog file={works ? active : null} shop={shop} logo={logo} onClose={() => setLarger(false)} />}
    </div>
  );
}

/** What is wrong with a picked file, by its own text and by filling in the examples. */
function problemsWith(html: string, shop: Shop, logo: string | null): string[] {
  const problems = checkTemplate(html);
  if (problems.length > 0) return problems;
  return SAMPLES.filter(({ view }) => !tryDraw(html, view, shop, logo)).map(({ label }) => `In the example "${label}", the invoice number, a line or an amount is missing from the page.`);
}

function DesignPart({ branding: { logo, design }, shop }: { branding: Branding; shop: Shop }) {
  const [picked, setPicked] = useState<DesignFile | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const save = useMutation({
    mutationFn: (file: DesignFile) => api.put<Branding>("/shop/design", file),
    meta: { errors: "toast" },
    onSuccess: () => {
      setPicked(null);
      toast.success("Invoices now use your design.");
    },
  });
  const turn = useMutation({
    mutationFn: (active: boolean) => api.put<Branding>("/shop/design/active", { active }),
    meta: { errors: "toast" },
    onSuccess: (_saved, active) => toast.success(active ? "Invoices now use your design." : "Invoices now use the standard design."),
  });
  const remove = useMutation({
    mutationFn: () => api.post<Branding>("/shop/design/remove"),
    meta: { errors: "toast" },
    onSuccess: () => toast.success("Your design was removed. Invoices use the standard design."),
  });
  const busy = save.isPending || turn.isPending || remove.isPending;

  const pick = async (file: File) => {
    setProblems([]);
    // A large file is not read at all.
    const html = file.size > MAX_DESIGN ? null : await file.text().catch(() => "");
    const found = html === null ? ["The file is too large. Use at most 300 KB, and no photos."] : problemsWith(html, shop, logo);
    if (html === null || found.length > 0) setProblems(found);
    else setPicked({ name: file.name.slice(0, 200), html });
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">Design</h3>
        <StatusBadge tone={design?.active ? "success" : "neutral"}>{design?.active ? "Your design in use" : "Standard design in use"}</StatusBadge>
      </div>
      {design && (
        <>
          <p className="break-words">
            {design.name}
            <span className="text-muted-foreground">{` · uploaded ${showDate(design.uploaded_at)}`}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => turn.mutate(!design.active)} disabled={busy} variant={design.active ? "outline" : "default"}>
              {design.active ? "Use the standard design" : "Use my design"}
            </Button>
            {!design.active && (
              <Button variant="outline" onClick={() => setPreviewing(true)}>
                <Eye aria-hidden /> Preview my design
              </Button>
            )}
            <Button variant="outline" onClick={() => saveFile(design.name, new Blob([design.html], { type: "text/html" }))}>
              <Download aria-hidden /> Download
            </Button>
            <ConfirmDialog
              trigger={
                <Button variant="ghost" disabled={busy}>
                  Remove design
                </Button>
              }
              title="Remove your invoice design?"
              description="Invoices go back to the standard design. Download the file first if you may want it again."
              confirm="Remove design"
              onConfirm={() => remove.mutate()}
              destructive
            />
          </div>
        </>
      )}
      <p className="text-muted-foreground">{design ? "To change your design, make a new file and upload it:" : "Make your own design with an AI such as ChatGPT or Claude:"}</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Copy the prompt and paste it into the AI. Add a picture of an invoice you like, if you have one.</li>
        <li>Save what it gives you as an .html file.</li>
        <li>Upload the file here, and check the preview.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void copy(PROMPT, "Prompt copied. Paste it into the AI.")}>
          <Copy aria-hidden /> Copy AI prompt
        </Button>
        <PickFile label="Invoice design file" accept=".html,.htm,text/html" onPick={(file) => void pick(file)} variant={design ? "outline" : "default"} disabled={busy}>
          <Upload aria-hidden /> {design ? "Upload a new design" : "Upload design"}
        </PickFile>
      </div>
      {problems.length > 0 && (
        <div className="grid gap-2 rounded-lg border border-destructive/35 p-3">
          <p role="alert" className="font-medium text-destructive">
            This design cannot be used yet. Copy the problems and paste them into the AI to have them fixed.
          </p>
          <ul className="max-h-60 list-disc space-y-1 overflow-y-auto pl-5 break-words">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          <Button variant="outline" size="sm" className="justify-self-start" onClick={() => void copy(`Fix these problems and give me the whole HTML file again:\n${problems.map((problem) => `- ${problem}`).join("\n")}`, "Problems copied. Paste them into the AI.")}>
            <Copy aria-hidden /> Copy problems
          </Button>
        </div>
      )}
      {picked && <PreviewDialog file={picked} shop={shop} logo={logo} onClose={() => setPicked(null)} onUse={() => save.mutate(picked)} busy={save.isPending} />}
      {previewing && design && <PreviewDialog file={design} shop={shop} logo={logo} onClose={() => setPreviewing(false)} />}
    </div>
  );
}

/** For the owner: the shop's logo, and a design of their own for invoices. */
export function InvoiceDesignSection() {
  const branding = useBranding();
  const shop = useShop();
  return (
    <Section title="Invoice design" description="Used for every invoice you open from now on, also older ones.">
      <QueryView query={branding} label="Loading the invoice design…" rows={3}>
        {(data) => (
          <div className="grid gap-6">
            <LogoPart logo={data.logo} />
            {shop.data && <CurrentPreview branding={data} shop={shop.data} />}
            {shop.data && <DesignPart branding={data} shop={shop.data} />}
          </div>
        )}
      </QueryView>
    </Section>
  );
}
