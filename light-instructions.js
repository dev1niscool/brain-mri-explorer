import {lightSpecs} from './light-geometry.js?v=1';

export function panelNotes(key,slice){
  const title=lightSpecs[key].title;
  const orientation=key==='sag'?
    'Sagittal view, with the front of the brain at the left edge.':
    key==='cor'?'Coronal view, with anatomical right on the left and the top of the head up.':
    'Axial view, with anatomical right on the left and the front at the top.';
  return `MRI LIGHT PRINT
${title} / Slice ${slice}

View the ridged face from the front. ${orientation}
The bright areas are thinner to let more light through. Smoothing,
contrast and thickness choices make this a decorative object.

PANEL
100 mm wide, 106.4 mm tall and 0.8 to 3.2 mm thick
Import in millimeters at 100%. Keep the supplied upright orientation.
Try translucent white PLA with a 0.4 mm nozzle and a 0.16 mm layer,
starting with a 0.20 mm first layer. Use solid infill or enough walls
to fill the thickness. Check the layer preview for gaps. Start with
a 5 to 8 mm brim and no supports. Slice separately from the foot.

If the print bed moves, aim the long bottom edge along the direction of
bed travel. Use a suitable speed for a tall, thin print. Remove the brim
carefully so the bottom edge can slide into the slot.

FOOT
92 by 38 by 10 mm. Print flat at the same scale as the panel.
An opaque PLA works well. Try three walls, 15% infill, 0.20 mm layers
and no supports. Let it cool before seating the panel.
The 3.2 mm edge slides about 6 mm into a 3.72 mm slot. Actual fit
depends on calibration. Remove burrs before trying the fit. Never force it.

LIGHT
Stand the panel in front of diffuse daylight or a cool LED. Keep the
plastic clear of the lamp, heat, direct sun and open flames. Color,
material and individual printer settings affect the result. The website
simulates transmitted light. Its brightness controls change only the preview.
`;
}
