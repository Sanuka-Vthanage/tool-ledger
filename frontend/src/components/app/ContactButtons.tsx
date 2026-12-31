import { MessageCircle, Phone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { whatsappLink } from "@/lib/whatsapp";

/** Call and WhatsApp links for a customer. Shows nothing when there is no number. */
export function ContactButtons({ name, phone, whatsapp }: { name: string; phone: string | null; whatsapp: string | null }) {
  if (!phone && !whatsapp) return null;
  return (
    <span className="flex gap-1.5">
      {phone && (
        <Button asChild variant="outline" size="xs">
          <a href={`tel:${phone.replace(/\s/g, "")}`} aria-label={`Call ${name}`}>
            <Phone aria-hidden /> Call
          </a>
        </Button>
      )}
      {whatsapp && (
        <Button asChild variant="outline" size="xs">
          <a href={whatsappLink(whatsapp)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${name}`}>
            <MessageCircle aria-hidden /> WhatsApp
          </a>
        </Button>
      )}
    </span>
  );
}
