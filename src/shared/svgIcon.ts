// A picture made of one path in a 24 x 24 box, as Material's icons are. This is shared with Bloom.
export function makeSvgIcon(
    doc: Document,
    path: string,
    size: number,
): SVGElement {
    const svgNamespace = "http://www.w3.org/2000/svg";
    const icon = doc.createElementNS(svgNamespace, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("width", `${size}`);
    icon.setAttribute("height", `${size}`);
    const shape = doc.createElementNS(svgNamespace, "path");
    shape.setAttribute("d", path);
    icon.appendChild(shape);
    return icon;
}
