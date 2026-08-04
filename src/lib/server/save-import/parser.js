import { spawn } from 'node:child_process'
import { Buffer } from 'node:buffer'
import process from 'node:process'

const DEFAULT_MAX_INPUT_BYTES = 8 * 1024 * 1024
const ABSOLUTE_MAX_INPUT_BYTES = 64 * 1024 * 1024
const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_UPLOAD_TIMEOUT_MS = 30_000
const DEFAULT_MAX_CONCURRENT = 2
const CHILD_ENVIRONMENT_KEYS = [
  'DOTNET_BUNDLE_EXTRACT_BASE_DIR',
  'DOTNET_ROOT',
  'DOTNET_ROOT_X64',
  'DOTNET_SYSTEM_GLOBALIZATION_INVARIANT',
  'HOME',
  'LANG',
  'LANGUAGE',
  'LC_ALL',
  'LD_LIBRARY_PATH',
  'LOCALAPPDATA',
  'PATH',
  'SystemRoot',
  'TEMP',
  'TMP',
  'TMPDIR',
  'TZ',
  'USERPROFILE',
  'WINDIR'
]

const boundedInteger = (value, fallback, min, max) => {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : fallback
}

const parserEnvironment = () =>
  Object.fromEntries(
    CHILD_ENVIRONMENT_KEYS.filter((key) => process.env[key] != null).map(
      (key) => [key, process.env[key]]
    )
  )

export const saveImportMaxBytes = () =>
  boundedInteger(
    process.env.SAV_IMPORT_MAX_BYTES,
    DEFAULT_MAX_INPUT_BYTES,
    64 * 1024,
    ABSOLUTE_MAX_INPUT_BYTES
  )

export const saveImportMaxConcurrent = () =>
  boundedInteger(
    process.env.SAV_IMPORT_MAX_CONCURRENT,
    DEFAULT_MAX_CONCURRENT,
    1,
    8
  )

export const saveImportUploadTimeoutMs = () =>
  boundedInteger(
    process.env.SAV_IMPORT_UPLOAD_TIMEOUT_MS,
    DEFAULT_UPLOAD_TIMEOUT_MS,
    1_000,
    120_000
  )

export class SaveParserError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'SaveParserError'
    this.status = status
    this.code = code
  }
}

export const readSaveUpload = async (
  request,
  {
    maxBytes = saveImportMaxBytes(),
    timeoutMs = saveImportUploadTimeoutMs()
  } = {}
) => {
  if (!request.body) return Buffer.alloc(0)

  const reader = request.body.getReader()
  const chunks = []
  let totalBytes = 0
  let abort
  let cancelDeadline = () => {}
  let terminalError

  const cancelReader = () => {
    reader.cancel().catch(() => {})
  }

  const deadline = new Promise((_, reject) => {
    const timer = setTimeout(() => {
      terminalError = new SaveParserError(
        408,
        'upload_timeout',
        'The save file upload timed out'
      )
      reject(terminalError)
      cancelReader()
    }, timeoutMs)
    cancelDeadline = () => clearTimeout(timer)
  })

  const cancelled = new Promise((_, reject) => {
    abort = () => {
      terminalError = new SaveParserError(
        499,
        'request_cancelled',
        'Save importing was cancelled'
      )
      reject(terminalError)
      cancelReader()
    }
    request.signal?.addEventListener('abort', abort, { once: true })
    if (request.signal?.aborted) abort()
  })

  try {
    let finished = false
    while (!finished) {
      const read = await Promise.race([
        reader.read(),
        deadline,
        cancelled
      ])
      if (terminalError) throw terminalError
      const { done, value } = read
      if (done) {
        finished = true
        continue
      }

      const chunk = Buffer.from(value)
      totalBytes += chunk.length
      if (totalBytes > maxBytes) {
        cancelReader()
        throw new SaveParserError(
          413,
          'save_too_large',
          'The save file is too large'
        )
      }
      chunks.push(chunk)
    }

    return Buffer.concat(chunks, totalBytes)
  } finally {
    cancelDeadline()
    request.signal?.removeEventListener('abort', abort)
    try {
      reader.releaseLock()
    } catch (_error) {
      // A timed-out read may still own the lock until cancellation settles.
    }
  }
}

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const textValue = (value, maxLength = 120) =>
  typeof value === 'string' ? value.slice(0, maxLength) : ''

const integerValue = (value, fallback = 0) =>
  Number.isSafeInteger(Number(value)) ? Number(value) : fallback

const optionalInteger = (value) =>
  value === null || value === undefined || value === ''
    ? null
    : integerValue(value, null)

const optionalBoolean = (value) =>
  typeof value === 'boolean' ? value : null

const optionalHex = (value, maxLength = 32) => {
  if (value === null || value === undefined) return ''
  const result = String(value).trim()
  return new RegExp(`^[0-9a-f]{1,${maxLength}}$`, 'i').test(result)
    ? result.toUpperCase()
    : ''
}

const sanitisePokemon = (value, source, fallbackSlot) => {
  if (!isRecord(value))
    throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned invalid Pokémon data')

  const speciesId = integerValue(value.speciesId, -1)
  if (speciesId <= 0 || speciesId > 10_000)
    throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned an invalid species')

  const identity = isRecord(value.identity) ? value.identity : value

  return {
    source,
    slot: integerValue(value.slot ?? value.slotIndex, fallbackSlot),
    speciesId,
    speciesName: textValue(value.speciesName),
    formId: optionalInteger(value.formId),
    formName: textValue(value.formName),
    nickname: textValue(value.nickname, 80),
    isNicknamed: value.isNicknamed === true,
    natureId: optionalInteger(value.natureId),
    natureName: textValue(value.natureName, 40),
    isShiny: value.isShiny === true,
    isEgg: value.isEgg === true,
    metLocationId: optionalInteger(value.metLocationId),
    metLocationName: textValue(value.metLocationName, 160),
    eggLocationId: optionalInteger(value.eggLocationId),
    eggLocationName: textValue(value.eggLocationName, 160),
    hasOriginalMetLocation: optionalBoolean(value.hasOriginalMetLocation),
    currentLevel: optionalInteger(value.currentLevel),
    originGeneration: optionalInteger(value.originGeneration),
    originVersionId: optionalInteger(value.originVersionId),
    originVersionName: textValue(value.originVersionName, 80),
    formatGeneration: optionalInteger(value.formatGeneration),
    originalTrainerName: textValue(value.originalTrainerName, 80),
    personalityValue: optionalHex(identity.personalityValue),
    encryptionConstant: optionalHex(identity.encryptionConstant),
    trainerId: optionalHex(identity.trainerId),
    checksumValid: optionalBoolean(value.checksumValid)
  }
}

export const sanitiseParsedSave = (value) => {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.save))
    throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned an unsupported response')

  const generation = integerValue(value.save.generation, -1)
  if (generation < 1 || generation > 9)
    throw new SaveParserError(422, 'unsupported_save', 'The Pokémon game generation is not supported')

  if (!Array.isArray(value.party) || !Array.isArray(value.boxes))
    throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned incomplete storage data')
  if (value.party.length > 6 || value.boxes.length > 64)
    throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned too many storage slots')

  const party = value.party.map((pokemon, index) =>
    sanitisePokemon(pokemon, { kind: 'party', index }, index)
  )

  let pokemonCount = party.length
  const boxes = value.boxes.map((box, boxIndex) => {
    if (!isRecord(box) || !Array.isArray(box.pokemon))
      throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned invalid box data')
    if (box.pokemon.length > 60)
      throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned too many Pokémon in a box')

    pokemonCount += box.pokemon.length
    return {
      index: integerValue(box.index, boxIndex),
      name: textValue(box.name, 80),
      pokemon: box.pokemon.map((pokemon, slotIndex) =>
        sanitisePokemon(
          pokemon,
          { kind: 'box', box: integerValue(box.index, boxIndex), index: slotIndex },
          slotIndex
        )
      )
    }
  })

  if (pokemonCount > 2_000)
    throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned too many Pokémon')

  const source = isRecord(value.source) ? value.source : {}
  const warningValues = Array.isArray(value.warnings) ? value.warnings : []

  return {
    schemaVersion: 1,
    source: {
      sizeBytes: integerValue(source.sizeBytes, 0),
      sha256: optionalHex(source.sha256, 64)
    },
    save: {
      generation,
      versionId: integerValue(value.save.versionId, 0),
      versionName: textValue(value.save.versionName, 80),
      saveType: textValue(value.save.saveType, 80),
      trainerName: textValue(value.save.trainerName, 80),
      languageId: integerValue(value.save.languageId, 0),
      languageName: textValue(value.save.languageName, 40),
      checksumsValid: optionalBoolean(value.save.checksumsValid)
    },
    party,
    boxes,
    warnings: warningValues.slice(0, 50).map((warning) => textValue(warning, 240))
  }
}

const parserFailure = (exitCode) => {
  if (exitCode === 4)
    return new SaveParserError(422, 'invalid_save', 'PKHeX could not recognise this save file')
  if (exitCode === 3)
    return new SaveParserError(422, 'invalid_save', 'The uploaded save file is invalid')
  return new SaveParserError(503, 'parser_failed', 'The save parser could not process this file')
}

export const createPkhexParser = ({
  executable =
    process.env.PKHEX_PARSER_PATH ||
    (process.env.PKHEX_PARSER_DLL ? 'dotnet' : undefined),
  commandArgs = process.env.PKHEX_PARSER_DLL
    ? [process.env.PKHEX_PARSER_DLL]
    : [],
  environment = parserEnvironment(),
  spawnProcess = spawn,
  timeoutMs = boundedInteger(
    process.env.SAV_IMPORT_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
    1_000,
    120_000
  ),
  maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
  maxConcurrent = saveImportMaxConcurrent()
} = {}) => {
  let active = 0

  return async (input, { signal } = {}) => {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
    const maxInputBytes = saveImportMaxBytes()

    if (!bytes.length)
      throw new SaveParserError(400, 'empty_save', 'Choose a non-empty save file')
    if (bytes.length > maxInputBytes)
      throw new SaveParserError(413, 'save_too_large', 'The save file is too large')
    if (!executable)
      throw new SaveParserError(503, 'parser_unavailable', 'Save importing is not configured')
    if (signal?.aborted)
      throw new SaveParserError(499, 'request_cancelled', 'Save importing was cancelled')
    if (active >= maxConcurrent)
      throw new SaveParserError(429, 'parser_busy', 'The save importer is busy; try again shortly')

    active += 1
    try {
      const raw = await new Promise((resolve, reject) => {
        let settled = false
        let stdoutBytes = 0
        let abort
        const stdout = []

        const child = spawnProcess(executable, [...commandArgs, '-'], {
          env: environment,
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe']
        })

        const finish = (callback, result) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          if (abort) signal?.removeEventListener('abort', abort)
          callback(result)
        }

        const stop = (error) => {
          child.kill('SIGKILL')
          finish(reject, error)
        }

        const timer = setTimeout(
          () => stop(new SaveParserError(504, 'parser_timeout', 'The save parser timed out')),
          timeoutMs
        )

        abort = () =>
          stop(
            new SaveParserError(
              499,
              'request_cancelled',
              'Save importing was cancelled'
            )
          )
        signal?.addEventListener('abort', abort, { once: true })
        if (signal?.aborted) abort()

        child.on('error', () =>
          finish(
            reject,
            new SaveParserError(503, 'parser_unavailable', 'The save parser could not be started')
          )
        )

        child.stdout.on('data', (chunk) => {
          stdoutBytes += chunk.length
          if (stdoutBytes > maxOutputBytes)
            return stop(
              new SaveParserError(503, 'parser_failed', 'The save parser returned too much data')
            )
          stdout.push(chunk)
        })

        // Drain diagnostics without logging trainer or Pokémon data.
        child.stderr.on('data', () => {})

        child.stdin.on('error', () => {})
        child.on('close', (code) => {
          if (settled) return
          if (code !== 0) return finish(reject, parserFailure(code))
          finish(resolve, Buffer.concat(stdout).toString('utf8'))
        })

        child.stdin.end(bytes)
      })

      try {
        return sanitiseParsedSave(JSON.parse(raw))
      } catch (error) {
        if (error instanceof SaveParserError) throw error
        throw new SaveParserError(502, 'invalid_parser_output', 'The save parser returned invalid JSON')
      }
    } finally {
      active -= 1
    }
  }
}

export const parseSaveFile = createPkhexParser()
