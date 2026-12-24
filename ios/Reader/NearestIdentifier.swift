// port of src/read/nearest.ts

struct NearestIdentifier {
  let identifier: [UInt8]
  let contradictedBits: Int
  let correlation: Double

  private static let identifierBits = PairCode.identifierBytes * 8
  private static let words = 5
  private static let doubtedPivots = 28

  private static let zero = PairCode.signs(
    for: [UInt8](repeating: 0, count: PairCode.identifierBytes)
  ).map { $0 > 0 }

  private static let generatorRows: [UInt32] = (0..<identifierBits).flatMap { bit -> [UInt32] in
    var identifier = [UInt8](repeating: 0, count: PairCode.identifierBytes)
    identifier[bit >> 3] = 0x80 >> UInt8(bit & 7)
    let signs = PairCode.signs(for: identifier)
    var row = [UInt32](repeating: 0, count: words)
    for index in 0..<PairCode.codeBits where (signs[index] > 0) != zero[index] {
      row[index >> 5] |= 1 << UInt32(index & 31)
    }
    return row
  }

  init(softBits: [Double]) {
    let bits = PairCode.codeBits
    let words = Self.words
    let zero = Self.zero
    let wanted = (0..<bits).map { (softBits[$0] > 0) != zero[$0] }
    let confidence = softBits.map { abs($0) }
    let order = (0..<bits).sorted {
      confidence[$0] == confidence[$1] ? $0 < $1 : confidence[$0] > confidence[$1]
    }

    let table = Storage<UInt32>(repeating: 0, count: Self.identifierBits * words)
    for (index, value) in Self.generatorRows.enumerated() { table[index] = value }
    var rows = (0..<Self.identifierBits).map { $0 * words }
    var pivots: [Int] = []
    for position in order {
      if pivots.count == Self.identifierBits { break }
      let word = position >> 5
      let mask: UInt32 = 1 << UInt32(position & 31)
      guard
        let found = (pivots.count..<Self.identifierBits).first(where: {
          table[rows[$0] + word] & mask != 0
        })
      else { continue }
      rows.swapAt(found, pivots.count)
      let row = rows[pivots.count]
      for other in rows where other != row && table[other + word] & mask != 0 {
        for index in 0..<words { table[other + index] ^= table[row + index] }
      }
      pivots.append(position)
    }

    var codeword = [UInt32](repeating: 0, count: words)
    func toggle(_ row: Int) {
      for index in 0..<words { codeword[index] ^= table[rows[row] + index] }
    }
    for (row, position) in pivots.enumerated() where wanted[position] { toggle(row) }

    func isSet(_ index: Int) -> Bool { (codeword[index >> 5] >> UInt32(index & 31)) & 1 == 1 }
    let flipCost = Storage<Double>(repeating: 0, count: bits)
    for index in 0..<bits {
      flipCost[index] = isSet(index) == wanted[index] ? confidence[index] : -confidence[index]
    }
    func cost(_ word: Int, _ value: UInt32) -> Double {
      var remaining = value
      var sum = 0.0
      while remaining != 0 {
        sum += flipCost[word * 32 + remaining.trailingZeroBitCount]
        remaining &= remaining - 1
      }
      return sum
    }
    let single = rows.map { row in
      (0..<words).reduce(0.0) { $0 + cost($1, table[row + $1]) }
    }

    var best = 0.0
    var flips: [Int] = []
    for first in pivots.indices {
      if single[first] < best {
        best = single[first]
        flips = [first]
      }
      if first < pivots.count - Self.doubtedPivots { continue }
      for second in (first + 1)..<max(first + 1, pivots.count) {
        var shared = 0.0
        for index in 0..<words {
          shared += cost(index, table[rows[first] + index] & table[rows[second] + index])
        }
        let total = single[first] + single[second] - 2 * shared
        if total < best {
          best = total
          flips = [first, second]
        }
      }
    }
    flips.forEach(toggle)

    var identifier = [UInt8](repeating: 0, count: PairCode.identifierBytes)
    var contradicted = 0
    var agreement = 0.0
    var energy = 0.0
    for index in 0..<bits {
      let value = isSet(index)
      if value != wanted[index] { contradicted += 1 }
      agreement += value == wanted[index] ? confidence[index] : -confidence[index]
      energy += confidence[index] * confidence[index]
      if index < Self.identifierBits, value != zero[index] {
        identifier[index >> 3] |= 0x80 >> UInt8(index & 7)
      }
    }
    self.identifier = identifier
    contradictedBits = contradicted
    correlation = energy > 0 ? agreement / (Double(bits) * energy).squareRoot() : 0
  }
}
