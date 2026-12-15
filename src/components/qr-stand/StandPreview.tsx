import { StandBack, StandFront, type StandFaceProps } from "./faces";
import { StandModel } from "./StandModel";

/** The interactive 3D stand, built from the same faces that are printed. */
export function StandPreview(props: StandFaceProps) {
  return <StandModel front={<StandFront {...props} />} back={<StandBack {...props} />} />;
}
