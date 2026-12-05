// Liquid Glass design tokens: every number that shapes the material or its
// motion lives here (docs/liquid-glass.md). Components never carry their own.

export const TOKENS = {
    // Material
    glassOpacity: 1.0,
    glassBlur: 40,
    glassSaturation: 1.15,
    glassBrightness: 1.0,
    refractionStrength: 14,
    refractionRadius: 0.9,       // lens thickness, as a fraction of the corner radius
    chromaticAberration: 1.5,
    fresnelIntensity: 0.34,
    fresnelPower: 3.2,
    specularIntensity: 1.0,
    specularSharpness: 1.0,
    rimIntensity: 0.55,
    // Continuous corners (a superellipse of this exponent): they start earlier along the edges than a circle of the same
    // radius and meet it on the diagonal. Where there is no room (a pill, a disc) they stay circular.
    cornerExponent: 3.2,
    // Physical optics: the slab of glass under the bevel, as a fraction of the lip's width, and the index of
    // refraction the strength setting is expressed at.
    glassSlab: 0.5,
    referenceIor: 1.5,
    // The "clear liquid" style: no surface blurs more than this, the lip of the lens is this much deeper and bends this
    // much more, the tint thins and what is behind gets more vivid.
    liquidBlur: 5,
    liquidDepth: 1.35,
    liquidRefraction: 1.3,
    liquidTint: 0.7,
    liquidSaturation: 1.25,
    // The "Revo" style: the numbers revo-shell gives the hyprliquid plugin for its dock. A lens as deep as the corner
    // radius, a light index of refraction and a very thick slab of glass under the bevel (in pixels), so that the rim
    // gathers what is far inside. Little blur, a faint tint, the light on the top and the bottom.
    revoIor: 1.18,
    revoSlab: 500,
    revoBlur: 6,
    revoTint: 0.4,
    revoSaturation: 1.1,
    shadowOpacity: 0.35,
    shadowBlur: 30,
    // Motion (milliseconds)
    animationFast: 180,
    animationNormal: 320,
    animationSlow: 520,
    // Materialization: how much stronger the optics are while the glass forms.
    materializeBoost: 1.8,
    materializeScale: 0.97,
    materializeBlurBoost: 1.7,
};

// Quality levels trade optics for speed. `auto` picks one from the settings.
export const QUALITY = {
    low: {blur: 0.55, chroma: 0, fresnel: 0, refraction: 0.6, sheen: 0.6},
    medium: {blur: 0.8, chroma: 0.5, fresnel: 0.6, refraction: 0.85, sheen: 0.85},
    high: {blur: 1, chroma: 1, fresnel: 1, refraction: 1, sheen: 1},
    ultra: {blur: 1.15, chroma: 1.2, fresnel: 1.2, refraction: 1.1, sheen: 1},
};

export const qualityOf = settings => {
    const name = settings.get_string('glass-quality');
    return QUALITY[name] ?? QUALITY.high;
};
