<template>
  <div id="load-box" v-if="!ready">
    <h5>Pathfinder Second Edition Character Sheet<br />for Wanderer's Guide</h5>
    <div style="flex-grow: 1; width: 100%">
      <div style="position: relative; height: 6vh; flex-grow: 1">
        <q-linear-progress :value="progress" style="min-height: 6vh; position: absolute" />
        <q-toggle style="
            position: absolute;
            left: 50%;
            top: 50%;
            transform: translate(-50%, -50%);
          " :label="`Generating ${interactiveMode ? 'Interactive' : 'Paper'} Sheet`" v-model="interactiveMode" />
      </div>
    </div>
    <div class="row" style="gap: 8px; margin-top: 8px">
      <q-card>
        <q-card-section>
          <h6>Load a Saved Character</h6>
          <q-table flat bordered dense hide-header :hide-bottom="saves.length <= 4" v-if="saves.length > 0"
            :rows="saves" :rows-per-page-options="[4]" :columns="COLUMNS" class="saves" row-key="filename">
            <template v-slot:header="props">
              <q-tr :props="props">
                <q-th v-for="col in props.cols" :key="col.name" :props="props">
                  {{ col.label }}
                </q-th>
                <q-th auto-width />
              </q-tr>
            </template>
            <template v-slot:body="props">
              <q-tr :props="props">
                <q-td v-for="col in props.cols" :key="col.name" :props="props">
                  {{ col.value }}
                </q-td>
                <q-td auto-width>
                  <q-btn icon="fa-solid fa-right-to-bracket" push v-on:click="loadCached(props.row.filename)" />
                  <q-btn icon="fa-regular fa-trash-can" push v-on:click="confirmDelete(props.row.filename)" />
                </q-td>
              </q-tr>
            </template>
          </q-table>
        </q-card-section>
      </q-card>
      <q-card>
        <q-card-section>
          <h6>Import a New Character</h6>
          <q-file v-model="file" label="Pick a file" accept=".guidechar,.json" filled
            style="max-width: 20em; align-self: flex-start" :item-aligned="true" @update:model-value="loadNew" />
        </q-card-section>
      </q-card>
    </div>
    <q-card class="self-center" style="margin-top: 8px">
      <q-card-section> (Experimental) Dark Mode
        <q-btn-toggle v-model="darkMode" text-color="primary" :options="[
          { icon: 'brightness_5', value: 'light' },
          { icon: 'brightness_2', value: 'dark' },
        ]" /></q-card-section>
    </q-card>
    <div id="update-hints">
      <q-card style="overflow-y: auto;" class="bg-info">
        <h6 style="text-align: center; margin: .5em 0 0 0;">Changelog</h6>
        <q-card-section style="padding: 8px 16px">
          <b>27/11/26</b>
          <ul style="margin: .5em 0;">
            <li>Added support for <b>ATTACK_ROLLS_BONUS</b> and weapons with more attack bonus than their potency rune
            </li>
            <li>Added support for <b>Conditional Modifiers</b> to attributes</li>
            <li>Fixed weapons not showing their extra damage</li>
            <li>Fixed a bug with custom operations that add conditional modifiers</li>
            <li>Fixed companions incorrectly showing same modifiers as their owner</li>
            <li>Added support for ability selections, which helps show companion specialization</li>
          </ul>
        </q-card-section>
        <q-card-section style="padding: 8px 16px">
          <b>18/11/26</b><br />
          Add Cursebound counter for Oracles
        </q-card-section>
        <q-card-section style="padding: 8px 16px">
          <b>16/11/26</b>
          <ul style="margin: .5em 0;">
            <li><b>Dark Mode (WIP)!</b></li>
            <li><b>Added Stats Breakdowns</b>
              <ul>
                <li>Ability Scores</li>
                <li>Attack Rolls</li>
                <li>Class DC</li>
                <li>Sources</li>
                <li>Weapon Damage</li>
              </ul>
            </li>
            <li><b>Improved Spell Preparing</b>
              <ul>
                <li>Fixed Uncommon + Rare spells not showing as such when prepping</li>
                <li>Added more complex spell filtering for prepared casters</li>
                <li>Prepared spells now auto-calculate their heightening for you below</li>
              </ul>
            </li>
            <li><b>New weapons layout</b> with pre-calculated crit damage</li>
            <li>Added Bespoke <b>Kineticist</b> Menus (Impulse Roll + Elemental Blast)</li>
            <li>Added v1 support for <b>Companions</b>! Familiars baseline supported, more to come</li>
            <li>Going forward, force a reload when an update is available</li>
          </ul>
        </q-card-section>
      </q-card>
    </div>
  </div>
  <InteractiveSheet v-if="ready && interactiveMode" :character="character" />
  <PaperSheet v-if="ready && !interactiveMode" :character="character" />
  <q-dialog v-model="deletePopup" persistent>
    <q-card class="q-pa-lg">
      <q-card-section class="row items-center" style="flex-wrap: nowrap; gap: 4px">
        <q-avatar icon="fa-regular fa-trash-can" color="primary" text-color="white" />
        <span class="q-ml-sm" style="font-size: 16px">Are you sure you want to delete this character from the
          cache?</span>
      </q-card-section>

      <q-card-actions align="right">
        <q-btn flat label="Cancel" color="primary" v-close-popup />
        <q-btn push label="Delete" color="primary" v-close-popup @click="deleteCharacter" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style>
#load-box {
  position: absolute;
  left: 50vw;
  transform: translate(-50%, -50%);
  width: 100vw;
  max-width: max-content;
  top: 50vh;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  text-align: center;
  font-size: .7rem;
}

#update-hints {
  position: absolute;
  left: calc(100% + 20px);
  top: 50%;
  transform: translate(0, -50%);
  max-height: 75vh;
  width: calc((100vw - 100%) / 2 - 60px);
  text-align: left;
}

#load-box .q-toggle__label {
  width: 19em;
}

.saves .q-table tbody td {
  font-size: 0.8em;
}
</style>

<script setup lang="ts">
import PCharacter from '@/character/character';
import InteractiveSheet from '@/pages/InteractiveSheet.vue';
import PaperSheet from '@/pages/PaperSheet.vue';
import { Ref, ref, watch } from 'vue';
import * as LS from '@/pages/localStorage';
import { QTableColumn, useQuasar } from 'quasar';
import CharacterWorker from '@/character/character-fs?worker';
const file = ref<File | null>(null);
const ready = ref(false);
const interactiveMode = ref(LS.loadGlobalOrDefault(true, 'interactive'));
watch(interactiveMode, (val) => {
  LS.saveGlobal(val, 'interactive');
});

const COLUMNS: QTableColumn[] = [
  {
    name: 'filename',
    required: true,
    label: 'File Name',
    align: 'left',
    field: (row) => row.filename,
    sortable: true,
  },
];

const saveWorker = new CharacterWorker();
const saves: Ref<Array<{ filename: string }>> = ref([]);

navigator.storage.getDirectory().then(async (dir) => {
  for await (const key of dir.keys()) {
    saves.value.push({ filename: key });
  }
});

const progress = ref(0);
const character = new PCharacter();

const loadCached = (filename: string) => {
  saveWorker.postMessage({ command: 'load', file: filename });
};
saveWorker.addEventListener('message', (message) => {
  if (message.data.command === 'load') {
    const data: DataView<ArrayBuffer> = message.data.file;
    const enc = new TextDecoder('utf-8');
    loadJSON(enc.decode(data));
  }
});

const deletePopup = ref(false);
const deletingFile = ref('');
const confirmDelete = (filename: string) => {
  deletingFile.value = filename;
  deletePopup.value = true;
};
const deleteCharacter = () => {
  saves.value = saves.value.filter((r) => r.filename != deletingFile.value);
  saveWorker.postMessage({ command: 'delete', file: deletingFile.value });
};

const loadNew = () => {
  if (file.value instanceof File) {
    saveWorker.postMessage({ command: 'save', file: file.value });
    const reader = new FileReader();
    reader.onload = () => loadJSON(reader.result as string);
    reader.readAsText(file.value);
  }
};

const loadJSON = (text: string) => {
  const characterFile = JSON.parse(text);
  const promises = character.load(characterFile);
  Promise.all(promises)
    .then(() => (ready.value = true))
    .catch((a) => {
      console.log(a);
    });
  for (const promise of promises) {
    promise.then(() => {
      progress.value += 1.0 / promises.length;
    });
  }
};

const $q = useQuasar();

const darkMode = ref<string>(localStorage['2e-sheet:dark-mode'] || 'light');
$q.dark.set(darkMode.value == 'dark');

watch(darkMode, (v) => {
  const isDark = v == 'dark';
  localStorage['2e-sheet:dark-mode'] = v;
  $q.dark.set(isDark);
})

</script>
