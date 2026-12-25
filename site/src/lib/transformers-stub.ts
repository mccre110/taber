/**
 * Stands in for @huggingface/transformers. The page scores its sample tabs with
 * vectors saved from the extension, so it never loads the model. Without this,
 * the build would need the root install and would ship the 27 MB WASM runtime.
 */
interface Env {
  allowRemoteModels?: boolean
  allowLocalModels?: boolean
  localModelPath?: string
  useBrowserCache?: boolean
  backends?: {
    onnx?: {
      wasm?: { numThreads: number; proxy: boolean; wasmPaths: unknown }
    }
  }
}

type Extractor = (
  texts: string[],
  options: object
) => Promise<{ dims: number[]; data: unknown }>

export const env: Env = {}

export async function pipeline(
  _task: string,
  _model: string,
  _options: object
): Promise<Extractor> {
  throw new Error("The landing page does not load the title model.")
}
