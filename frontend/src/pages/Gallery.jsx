import { Feature } from "@/components/corporate/Editorial";
import { PageHero } from "@/components/corporate/Shared";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, mediaUrl } from "@/lib/api";
import SEO from "@/components/SEO";
import { Dialog, DialogContent } from "@/components/ui/dialog";

export default function Gallery() {
  const { data } = useQuery({ queryKey: ["gallery"], queryFn: async () => (await api.get("/gallery")).data });
  const [active, setActive] = useState(null);
  const albums = [...new Set((data || []).map((g) => g.album))];

  return (
    <div>
      <SEO title="Gallery" description="Photo gallery of VETMECH facilities, team and field activities." />
      <PageHero eyebrow="Photo albums" title="Photo gallery" description="Explore VETMECH through photographs of the people, products and activities behind our work."/>
      <div className="vm-container py-10">
         {data && !albums.length && <p>There are no published albums yet.</p>}
        {albums.map((album) => (
          <div key={album} className="mb-10">
            <h2 className="font-heading text-xl font-bold text-vm-ink mb-4">{album}</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(data || []).filter((g) => g.album === album).map((g) => (
                <button key={g.id} onClick={() => setActive(g)} className="group rounded-lg overflow-hidden border border-[#E2E8F0] aspect-video" data-testid={`gallery-item-${g.id}`}>
                  <img src={mediaUrl(g.image)} alt={g.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Dialog open={!!active} onOpenChange={(v) => !v && setActive(null)}>
        <DialogContent className="max-w-3xl p-2">
          {active && <><img src={mediaUrl(active.image)} alt={active.title} className="w-full rounded" /><p className="p-3 font-medium text-vm-ink">{active.title}</p></>}
        </DialogContent>
      </Dialog>
      <Feature scene={3} label="Photo albums" title="A closer look at our work" to="/news" action="News & articles"><p>Browse the albums on this page and select a photograph to see it at a larger size. For the context behind an event, visit News & Articles.</p><p>If you need a photograph for a professional presentation or publication, contact our team with the album name, a description of the image and how you intend to use it.</p></Feature>
    </div>
  );
}
