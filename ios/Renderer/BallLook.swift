// port of src/render/look.ts

struct BallLook {
  struct Cloud: Equatable {
    let count: Int
    let size: Double
    let share: Double
  }

  struct Tint {
    let color: SIMD3<Float>
    let share: Float
  }

  let depth: Double
  let clouds: [Cloud]
  let lit: Double
  let life: Double
  let glitter: Double
  let flash: Double
  let glintSparks: Double
  let glintLight: Double
  // nil uses the hue asked for
  let palette: [Tint]?
  let exposure: Double
  let bloom: Double

  static func named(_ name: String?) -> BallLook {
    switch name {
    case "dust": dust
    case "glow": glow
    default: nebula
    }
  }

  static let nebula = dusty(palette: [
    Tint(color: SIMD3(0.08, 0.9, 0.74), share: 0.42),
    Tint(color: SIMD3(1, 0.16, 0.62), share: 0.31),
    Tint(color: SIMD3(0.22, 0.42, 1), share: 0.27),
  ])
  static let dust = dusty(palette: nil)
  static let glow = BallLook(
    depth: 0.03,
    clouds: [
      Cloud(count: 700_000, size: 0.18, share: 0.58),
      Cloud(count: 700_000, size: 0.11, share: 0.34),
    ],
    lit: 1, life: 1, glitter: 1.5, flash: 9, glintSparks: 0.03, glintLight: 0.3, palette: nil,
    exposure: 0.5, bloom: 0.115)

  private static func dusty(palette: [Tint]?) -> BallLook {
    BallLook(
      depth: 0.085,
      clouds: [
        Cloud(count: 110_000, size: 0.24, share: 0.62),
        Cloud(count: 90_000, size: 0.15, share: 0.38),
      ],
      lit: 0.5, life: 5, glitter: 0.5, flash: 5, glintSparks: 0.04, glintLight: 0.22,
      palette: palette, exposure: 0.5, bloom: 0.1)
  }

  // colors replace the palette's own, a look without a palette takes the first
  func tints(_ colors: [SIMD3<Float>], fallback: SIMD3<Float>) -> [Tint] {
    guard let palette else { return [Tint(color: colors.first ?? fallback, share: 1)] }
    if colors.isEmpty { return palette }
    return palette.enumerated().map {
      Tint(color: colors[$0.offset % colors.count], share: $0.element.share)
    }
  }
}
