"use client";
import { FORMATS, slideHtml, type BrandLook, type DesignFormat, type Slide } from "@sector/shared/studio";
import { usePicture, type BrandFile } from "./studio";

/** One slide, drawn with the same template as the downloaded file. The frame runs no scripts. */
export function SlidePreview({ format, slide, index, total, look, width, label }: { format: DesignFormat; slide: Slide; index: number; total: number; look: BrandLook; width: number; label: string }) {
  const picture = usePicture(slide.layout === "picture" ? slide.pictureId : null), logo = usePicture(look.logoId);
  const size = FORMATS[format], scale = width / size.width;
  return <div className="ds-preview" role="img" aria-label={label} style={{ width, height: size.height * scale }}>
    <iframe title={label} aria-hidden="true" tabIndex={-1} sandbox="" scrolling="no" srcDoc={slideHtml({ format, slide, index, total, look, picture, logo })}
      style={{ width: size.width, height: size.height, transform: `scale(${scale})` }} />
  </div>;
}

export function Thumb({ file }: { file: BrandFile }) {
  const uri = usePicture(file.id);
  return uri ? <img className="ds-thumb" src={uri} alt="" /> : <span className="ds-thumb" aria-hidden="true" />;
}
export const pictureName = (file: BrandFile) => (file.kind === "ai_picture" ? `AI picture: ${file.name}` : file.name);

/** Photos and AI pictures to choose from. Photos without consent are shown, but can't be picked. */
export function PicturePicker({ files, chosen, onToggle, legend }: { files: BrandFile[]; chosen: string[]; onToggle: (id: string) => void; legend: string }) {
  const pictures = files.filter((f) => f.kind === "photo" || f.kind === "ai_picture");
  if (!pictures.length) return <p className="small">No pictures yet. Add your team&apos;s photos under Your brand.</p>;
  return <div className="ds-pictures" role="group" aria-label={legend}>{pictures.map((file) => {
    const blocked = file.missingConsentFor.length > 0;
    return <button type="button" key={file.id} className="ds-picture" aria-pressed={chosen.includes(file.id)} disabled={blocked && !chosen.includes(file.id)} onClick={() => onToggle(file.id)}>
      <Thumb file={file} /><span className="ds-picture-name">{pictureName(file)}</span>{blocked && <span className="ds-picture-note">Needs photo consent</span>}
    </button>;
  })}</div>;
}
