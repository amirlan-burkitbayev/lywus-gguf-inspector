# GGML tensor storage layouts

[layouts.mjs](./layouts.mjs) records the tensor type ID, name, number of elements per block and encoded bytes per block for [llama.cpp revision `96585a55b40f7262bffabb0093e13ed3de24f4e7`](https://github.com/ggml-org/llama.cpp/commit/96585a55b40f7262bffabb0093e13ed3de24f4e7). These are GGML tensor IDs. File-level quantization labels and GGUF metadata value types have separate numbering.

## Source checks

- The [C enum](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/include/ggml.h#L218-L264) and [Python enum](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/gguf-py/gguf/constants.py#L7839-L7876) agree on 37 assigned IDs. The IDs are sparse. For example, `PTQ1_0` is 143.
- The [C type traits](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/ggml.c#L641-L971) specify the block length and storage type. For the nine scalar types, each block holds one value. The header defines the [16-bit and 8-bit float storage types](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/include/ggml.h#L197-L211).
- For the 28 packed types, the [block constants](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/ggml-common.h#L100-L101) and [structure size assertions](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/ggml-common.h#L200-L498) account for scales, offsets and auxiliary fields. All 37 pairs in the module were checked against both the C definitions and the [Python size formulas](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/gguf-py/gguf/constants.py#L8098-L8137) at the same revision.

The lookup returns `null` for eight explicitly removed IDs (4, 5, 31–33, 36–38) and `undefined` for unassigned IDs (44–142) or IDs outside this revision's table. Neither result supplies a byte count. A gap between adjacent offsets can contain padding and cannot establish the size of an unknown type.

## Calculating an extent

Use dimensions in GGUF storage order. For a supported type, let `B` be elements per block and `S` bytes per block. Following [GGML row sizing](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/ggml.c#L1358-L1375) and the [GGUF reader](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/gguf.cpp#L724-L757), require `dim[0] % B == 0` before dividing. Compute with exact integers.

```text
row_bytes     = (dim[0] / B) * S
payload_bytes = row_bytes * product(dim[1:])    # empty product = 1
start         = data_section_start + tensor_offset
end_exclusive = start + payload_bytes
```

For `Q4_0`, a block has 32 values in 16 packed bytes plus a 2-byte scale. A tensor with dimensions `[64, 3]` occupies `2 * 18 * 3 = 108` bytes. Dimensions `[16, 2]` fail because each row is too short for a whole block, even though the tensor has 32 values in total.

Alignment padding lies outside this payload. The [upstream reader also checks padded offsets in directory order](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/gguf.cpp#L776-L815). Knowing the byte range alone does not establish that a runtime can load, decode or execute the tensor.

## Inspection profile

Compare the [GGUF specification](https://github.com/ggml-org/ggml/blob/1b7fc2e968acd728a254926a97e673ce375e0942/docs/gguf.md#L269-L390) with the [reference reader](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/ggml/src/gguf.cpp#L445-L815).

- The specification includes big-endian v3. The native reader accepts native-endian v2 and v3. Inspection supports only little-endian v3.
- The specification calls for a multiple of eight. The reader requires a positive power of two. Inspection uses powers of two from 8 to 65,536, default 32.
- The specification allows up to 64 bytes per tensor name. The reader reserves a terminator in its default 64-byte buffer. Inspection accepts unique, nonempty UTF-8 names up to 63 bytes without NUL and one to four positive dimensions. Zero-size layouts are outside this profile.
- The specification describes dotted ASCII lower_snake_case keys up to 65,535 bytes. The reader allows a wider grammar. Inspection accepts nonempty dot-separated segments containing ASCII letters, digits, underscores or hyphens. This accommodates uppercase extensions, indexed keys and [hyphenated upstream architecture names](https://github.com/ggml-org/llama.cpp/blob/96585a55b40f7262bffabb0093e13ed3de24f4e7/gguf-py/gguf/constants.py#L1689-L1749). Bounded nested arrays can be inspected even though this reader rejects them.
