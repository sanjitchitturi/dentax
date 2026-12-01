(module
  (memory (export "memory") 1)
  (data (i32.const 0) "\0d\19\13\3d\23\31\2f\3b\37\0b\27\33\1b\21\1d\39\05\11\09\17\72\66\6c\42\5c\4e\50\44\48\74\00\0b\0d\0e\13\19\1c\15\16\1a")

  (func (export "decode") (param $ptr i32) (param $len i32) (result i32)
    (if (i32.ne (local.get $len) (i32.const 95))
      (then (return (i32.const 0))))
    (if (call $try (local.get $ptr))
      (then (return (i32.const 256))))
    (call $invert (local.get $ptr))
    (if (call $try (i32.const 1024))
      (then (return (i32.const 256))))
    (i32.const 0))

  (func $invert (param $src i32)
    (local $i i32)
    (local.set $i (i32.const 0))
    (block $done
      (loop $copy
        (br_if $done (i32.ge_u (local.get $i) (i32.const 95)))
        (i32.store8
          (i32.add (i32.const 1024) (local.get $i))
          (i32.xor (i32.load8_u (i32.add (local.get $src) (local.get $i))) (i32.const 1)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $copy))))

  (func $try (param $base i32) (result i32)
    (local $i i32)
    (local $packed i32)
    (local $digit i32)
    (local $parity i32)
    (local $bit i32)
    (if (i32.eqz (call $is101 (local.get $base) (i32.const 0)))
      (then (return (i32.const 0))))
    (if (i32.eqz (call $is_center (local.get $base)))
      (then (return (i32.const 0))))
    (if (i32.eqz (call $is101 (local.get $base) (i32.const 92)))
      (then (return (i32.const 0))))
    (local.set $parity (i32.const 0))
    (local.set $i (i32.const 0))
    (block $left_done
      (loop $left
        (br_if $left_done (i32.ge_u (local.get $i) (i32.const 6)))
        (local.set $packed (call $pack7 (local.get $base) (i32.add (i32.const 3) (i32.mul (local.get $i) (i32.const 7)))))
        (local.set $digit (call $match (local.get $packed) (i32.const 0)))
        (local.set $bit (i32.const 0))
        (if (i32.eq (local.get $digit) (i32.const 255))
          (then
            (local.set $digit (call $match (local.get $packed) (i32.const 10)))
            (local.set $bit (i32.const 1))
            (if (i32.eq (local.get $digit) (i32.const 255))
              (then (return (i32.const 0))))))
        (call $store (i32.add (local.get $i) (i32.const 1)) (local.get $digit))
        (local.set $parity (i32.or (i32.shl (local.get $parity) (i32.const 1)) (local.get $bit)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $left)))
    (local.set $digit (call $match (local.get $parity) (i32.const 30)))
    (if (i32.eq (local.get $digit) (i32.const 255))
      (then (return (i32.const 0))))
    (call $store (i32.const 0) (local.get $digit))
    (local.set $i (i32.const 0))
    (block $right_done
      (loop $right
        (br_if $right_done (i32.ge_u (local.get $i) (i32.const 6)))
        (local.set $packed (call $pack7 (local.get $base) (i32.add (i32.const 50) (i32.mul (local.get $i) (i32.const 7)))))
        (local.set $digit (call $match (local.get $packed) (i32.const 20)))
        (if (i32.eq (local.get $digit) (i32.const 255))
          (then (return (i32.const 0))))
        (call $store (i32.add (i32.const 7) (local.get $i)) (local.get $digit))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $right)))
    (i32.store8 (i32.const 269) (i32.const 0))
    (i32.const 1))

  (func $pack7 (param $base i32) (param $at i32) (result i32)
    (local $value i32)
    (local $k i32)
    (local.set $value (i32.const 0))
    (local.set $k (i32.const 0))
    (block $done
      (loop $bits
        (br_if $done (i32.ge_u (local.get $k) (i32.const 7)))
        (local.set $value
          (i32.or
            (i32.shl (local.get $value) (i32.const 1))
            (i32.and
              (i32.load8_u (i32.add (local.get $base) (i32.add (local.get $at) (local.get $k))))
              (i32.const 1))))
        (local.set $k (i32.add (local.get $k) (i32.const 1)))
        (br $bits)))
    (local.get $value))

  (func $match (param $packed i32) (param $table i32) (result i32)
    (local $i i32)
    (local.set $i (i32.const 0))
    (block $done
      (loop $scan
        (br_if $done (i32.ge_u (local.get $i) (i32.const 10)))
        (if (i32.eq (local.get $packed) (i32.load8_u (i32.add (local.get $table) (local.get $i))))
          (then (return (local.get $i))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $scan)))
    (i32.const 255))

  (func $store (param $index i32) (param $digit i32)
    (i32.store8
      (i32.add (i32.const 256) (local.get $index))
      (i32.add (i32.const 48) (local.get $digit))))

  (func $is101 (param $base i32) (param $at i32) (result i32)
    (i32.and
      (i32.and
        (i32.eq (i32.load8_u (i32.add (local.get $base) (local.get $at))) (i32.const 1))
        (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.add (local.get $at) (i32.const 1)))) (i32.const 0)))
      (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.add (local.get $at) (i32.const 2)))) (i32.const 1))))

  (func $is_center (param $base i32) (result i32)
    (i32.and
      (i32.and
        (i32.and
          (i32.and
            (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.const 45))) (i32.const 0))
            (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.const 46))) (i32.const 1)))
          (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.const 47))) (i32.const 0)))
        (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.const 48))) (i32.const 1)))
      (i32.eq (i32.load8_u (i32.add (local.get $base) (i32.const 49))) (i32.const 0))))
)
