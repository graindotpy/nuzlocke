import { Buffer } from 'node:buffer'

const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)

const mode = Buffer.concat(chunks).toString('utf8')

if (mode === 'invalid') {
  process.stderr.write(JSON.stringify({ error: 'unsupported test save' }))
  process.exit(4)
}

if (mode === 'bad-json') {
  process.stdout.write('{')
  process.exit(0)
}

if (mode === 'hang') {
  setTimeout(() => process.exit(0), 10_000)
} else {
  process.stdout.write(
    JSON.stringify({
      schemaVersion: 1,
      source: { sizeBytes: mode.length, sha256: 'A'.repeat(64) },
      save: {
        generation: 3,
        versionId: 3,
        versionName: 'Emerald',
        trainerName: 'May',
        languageId: 2,
        languageName: 'English'
      },
      party: [
        {
          slotIndex: 0,
          speciesId: 258,
          speciesName: 'Mudkip',
          formId: 0,
          formName: '',
          nickname: 'Kip',
          natureId: 3,
          natureName: 'Adamant',
          isShiny: false,
          metLocationId: 16,
          metLocationName: 'Route 101',
          hasOriginalMetLocation: false,
          currentLevel: 12,
          originGeneration: 4,
          originVersionId: 10,
          originVersionName: 'Platinum',
          formatGeneration: 3,
          originalTrainerName: 'Dawn',
          checksumValid: false,
          identity: {
            personalityValue: '00112233',
            encryptionConstant: '44556677',
            trainerId: 'AABBCCDD'
          },
          ignored: 'not returned'
        }
      ],
      boxes: [
        {
          index: 0,
          name: 'Box 1',
          pokemon: [
            {
              slot: 2,
              speciesId: 263,
              speciesName: 'Zigzagoon',
              nickname: '',
              natureId: 4,
              natureName: 'Naughty',
              isShiny: true,
              metLocationId: 17,
              metLocationName: 'Route 102',
              personalityValue: '1234',
              encryptionConstant: '5678',
              trainerId: '9ABC'
            }
          ]
        }
      ],
      warnings: []
    })
  )
}
