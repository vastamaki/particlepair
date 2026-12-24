// a fixed buffer without the bounds and copy checks of an Array

final class Storage<Element> {
  let count: Int
  let base: UnsafeMutablePointer<Element>

  init(repeating value: Element, count: Int) {
    self.count = count
    base = .allocate(capacity: max(1, count))
    base.initialize(repeating: value, count: max(1, count))
  }

  deinit {
    base.deinitialize(count: max(1, count))
    base.deallocate()
  }

  @inline(__always)
  subscript(index: Int) -> Element {
    get { base[index] }
    set { base[index] = newValue }
  }

  func fill(_ value: Element) {
    base.update(repeating: value, count: count)
  }

  func copy() -> Storage<Element> {
    let duplicate = Storage(repeating: base[0], count: count)
    duplicate.base.update(from: base, count: count)
    return duplicate
  }
}
