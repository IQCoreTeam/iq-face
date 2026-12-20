import type { ModelFileEntry } from "../types.ts";

/**
 * Curated non-model datasets whose every file was inscribed on Solana IQ.
 * Byte lengths and SHA-256 digests match the gateway's X-IQ-Digest headers for
 * each source signature (checked against gateway.solanainternet.com/media/<sig>).
 */

const SIGNER_MAIN = "Axo6KLwdT9ecCMMT3DMQTh67xxoiGdpusJwZdVoGJGLW";

type CuratedFileSeed = readonly [filename: string, role: string, bytes: number, sha256: string, sourceSig: string, mime?: string];

export interface CuratedDatasetSeed {
  readonly id: string;
  readonly org: string;
  readonly name: string;
  readonly category: string;
  readonly license: string;
  readonly summary: string;
  readonly files: readonly CuratedFileSeed[];
}

export const CURATED_DATASET_SEEDS: readonly CuratedDatasetSeed[] = [
  {
    id: "kokoro-82m-voice-embeddings",
    org: "hexgrad",
    name: "kokoro-82m-voice-embeddings",
    category: "Audio embeddings",
    license: "Apache-2.0",
    summary: "Seven Kokoro-82M speaker style tensors (510 x 256 float32 each) used to condition the 24 kHz TTS decoder.",
    files: [
      ["kokoro-af_heart.bin", "Heart", 522_240, "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b", "5DAF4nhiaPxtoTSJU3PVkH5YvhqhvpZWgaGhYVqbwkZbt4Qu14ez561sizQsef1iQxhfChkUCKbRvVvmvYZd5DnE"],
      ["kokoro-af_bella.bin", "Bella", 522_240, "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b", "5HxZUXkSTmEzLh8KeV5rK1ewdCSpCfehGskrFvy42v1mrNPcaWADJRRwzfm4SXWjL93AFUduRxHKqVTc8vzfXALB"],
      ["kokoro-af_sky.bin", "Sky", 522_240, "4435255c9744f3f31659e0d714ab7689bf65d9e77ec1cce060f083912614f0b9", "HXgBiCHPMJA6YW7qAG9fivS6sszLUiRyKAPWC44raTmWZW9mNditvqa13TbRQg9QYEbfsfdaSTYgKHHWoqusS38"],
      ["kokoro-am_michael.bin", "Michael", 522_240, "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1", "5FAXzVwiDzVYTsEFv4SsM6Vka49jjRpAGxquBWHBKeos8xT9hv2KR3rZkiMhXcND8bWFnTPqH6aqWrucgW3LSMr1"],
      ["kokoro-am_adam.bin", "Adam", 522_240, "162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716", "3bR4WapVeFEhg3Ro9cYUqdkzNJGkuJXzXqHm7ZwevFJHo9w6y4b9QSrbRBZHgGPCFmsXn55Sx11o439JrXnVSEe8"],
      ["kokoro-bf_emma.bin", "Emma", 522_240, "669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73", "Kk64tpbKsCDcb7KZAK1Ch3ctLEesYSP6YC7hAS1rMx8PKsvjE5LQsgLemHfbenfCBam5XzUAXP9pQ44vMckJ1hz"],
      ["kokoro-bm_george.bin", "George", 522_240, "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc", "3NVknSsYpENS8aycEwkKCj57VBi7U3M93yZokfQAdWkp2afimKZuHFVfKT1XTPdznKfsysm9S8GswSng3Fw4VMZp"],
    ],
  },
  {
    id: "kitten-tts-nano-voices",
    org: "KittenML",
    name: "kitten-tts-nano-voices",
    category: "Audio embeddings",
    license: "Apache-2.0",
    summary: "Eight KittenTTS Nano 0.8 speaker conditioning tensors (400 KiB each).",
    files: [
      ["kitten-bella.bin", "Bella", 409_600, "0f56274d033abbb4103140ff346e4f343c31dd0d2d3a45269a0988245291330e", "2saZnj3UJhGAdsdf4kbtePHRd12tHXxfnBpFxThvsAzMVi5k4yaCxpPye5Wk2CwtvYqLcPHEJ4rtUha6yCp46qYq"],
      ["kitten-jasper.bin", "Jasper", 409_600, "5e0b649453ac74ca91dfc6730fb318567fc34a24bca9e910cdb39f07e611a83f", "T6QDyFduvi9Mi6H2qnwB18q9QkD7NtZbgzD7SQxrKDDS1Zw2PENtj4y47JYWG9T3YkCY4pgnBMwMZC2sb1upqKZ"],
      ["kitten-luna.bin", "Luna", 409_600, "33c236c8ae79ba95c257c7b47196f22ec9d81a392e96aa0fb3a6397ac4294f29", "4XvJEMfm7Lqbn57w1u7MrEDwRRu2qdJ83sEh14xgZNaTdUaHHcwhQTKQM4Co9pCkCXG99jAGpz5KXBy4eqPsFDN3"],
      ["kitten-bruno.bin", "Bruno", 409_600, "388af21b8452d723738e1cc625838182cd306e36cbffc3ab2e9f310644783a18", "2QEJpyAsddSz1XafHsf63i1h2MA58vXsbF5evTXftT4ZBe4y9spJ6rBW4gNgy9bJyxg5SXeWrJsT521cht8Knrg6"],
      ["kitten-rosie.bin", "Rosie", 409_600, "ae9a2bc901bfd2ca906e3be4996cbb5618b5a3724bef574f828cb1c1d94f7da9", "2xWx3SaGQW8erVcymRkYKXbqVT6hp3qdbQx81zuyHcM2KcE9uhnLSF5eFGyZivf7HVNXKzMW5rELxgGRqNaVLu1V"],
      ["kitten-hugo.bin", "Hugo", 409_600, "1e036f1166acf869ba42d20a6f77ee13433f3959b44600af210e67b332cb53ca", "56agRhYiW9thpYdEeBftxVUbu6XdyRJNXytWNppJV4azyNghdPasQEFeJAbZScTJL8yGvEQMwnS1CNxdhabtJYBF"],
      ["kitten-kiki.bin", "Kiki", 409_600, "4038768964607180b8e11e510056b9922b30b765a0f151517047143c56ff700b", "4162BBvLmZ2vpyMviqMqyFWFWH6YkpQH5NKvbVdhvjKJeTxoKgX4rdjRpXFaz1tYWj7MZ3VCd8fxph31AwbZzNNj"],
      ["kitten-leo.bin", "Leo", 409_600, "106a8a5a8a02b82220cca9f467d638c8558e6e3d8f54b59ea54b326cbc91502d", "4CyGgFLNw9xqj7NstVHHf7wUmEj3DNvMUhVoRYzLUF5dt8w9LpjRSvUaTo1JhvoQyqr7FC51YExW7RmCE48jSP8v"],
    ],
  },
  {
    id: "browser-tokenizers",
    org: "IQCoreTeam",
    name: "browser-tokenizers",
    category: "Tokenizers",
    license: "MIT",
    summary: "Tokenizer and vocabulary files for the on-chain LFM2-VL, MusicGen (T5), SDXS (CLIP BPE), Moonshine and Pocket-TTS pipelines.",
    files: [
      ["lfm2-vl-tokenizer.json", "LFM2-VL tokenizer", 3_297_552, "110f0ce6590eb6dfc502d56926e76935d2f2aee68fa78db2202295913fb73168", "3ki71WEoM2dbnojZjrphnkN4WrohRJrbVraA8pnreHS4HCAahuQgSqpWwkdpEVyvUHtUrkbADh5tnjwW4msmkTvg", "application/json"],
      ["musicgen-tokenizer.json", "T5 Unigram tokenizer", 2_422_191, "a45ba2af379e1d559dbbdf176bb6a338945019534a20e15e07d22bbd0a7544b3", "53Eoyb8NQza41Rh2cstLczMKebV2rQXiVEZQSc1ee9HyeLZLeTpoEtDMRF4i8CayoosvzQK4QcFEzqfTLfbeTSSv", "application/json"],
      ["vocab.json", "CLIP BPE vocab", 1_059_962, "e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349", "29pN9wNnhhXDnpr6qUtzwZxHd7zKwgsewzsiwN76xxayYeTaCArtK3YS8KCRnWLxZizCEs66i6XgSr3XU858r39Q", "application/json"],
      ["merges.txt", "CLIP BPE merges", 524_619, "9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a", "2DiBTWueqg66ZKxd5WurK8H5qVnGE9wk3Lmi4Q4a94GAiU6T5hWumkZ7gvnfrMzTWF9KfXWowubQqb4murQFDLNs", "text/plain"],
      ["moonshine-tiny-vocab.json", "Moonshine vocab", 307_260, "608ca83fc874507e0ff72d0505dc39d9cc95b100e0ce979dbc1625aedd94b532", "2aa7b9JoowLneAiKAToiW3skR5kRo2g8Nz85yoscvZ7P7Gdcutfx28uyWYT6k8fH9Lyc9SuGDAXHbdXByVk54EjH", "application/json"],
      ["pocket-tts-meta.json", "Pocket-TTS metadata", 124_440, "d2aa00a4cdfcabc1a3304b2a4c9dae00747edf77dca953f4288b71dd492d1729", "2nfvsTpVVuvfmi31opsJkBFjAxmfgMkz8FjvdKfztxLtFPHFYXQuQWgMhbwt1LxZD6jW1mZzxTB9zGc8oCSCggQj", "application/json"],
    ],
  },
];

export function curatedSeedToFiles(seed: CuratedDatasetSeed): ModelFileEntry[] {
  return seed.files.map(([filename, role, bytes, sha256, sourceSig, mime]) => ({
    id: `${seed.id}-${filename}`,
    filename,
    role,
    bytes,
    sha256,
    sourceSig,
    chain: "solana",
    mime: mime ?? "application/octet-stream",
    blockTime: null,
    signer: SIGNER_MAIN,
    hasTorrentSeed: false,
  }));
}
