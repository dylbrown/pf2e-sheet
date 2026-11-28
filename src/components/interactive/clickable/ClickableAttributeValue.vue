<template>
  <Clickable :popup-class="popupClass" :disabled="!enabled">
    <template #label><span :class="noBuffTint ? '' : buffClass" style="position: relative;">{{ Util.signed(actualTotal)
        }}<template v-if="enabled"><sup
            style="position: absolute; font-size: .75em; right: -.4em; top: -.4em;">*</sup></template></span></template>
    <span style="text-wrap: wrap; display: block; max-width: 25vw;">
      <ul style="margin: 0; padding-inline-start: 1.5em;">
        <template v-for="(condition, i) in attrEntry.conditionals">
          <li>{{ condition.text }} <i>(from {{ condition.source }})</i></li>
        </template>
      </ul>
    </span>
  </Clickable>
</template>
<script setup lang="ts">
import { Character } from '@/character/character';
import { Attribute, Proficiency, Score, Weapon } from '@/character/model';
import { applyMods, calculateMods, getAttackMods, StatModType } from '@/character/modifiers';
import * as Util from '@/character/util';
import { capitalize, computed } from 'vue';
import Clickable from './Clickable.vue';

const props = defineProps<{
  attribute: Attribute;
  lore?: string;
  character: Character;
  popupClass?: string;
  dc?: boolean;
  weapon?: Weapon;
  label?: string;
  noBuffTint?: boolean;
}>();

let attribute = props.attribute;

let name = Attribute[props.attribute];

let attrEntry = props.character.attributes[props.attribute];

const isLore = props.attribute == Attribute.LoreChecks && props.lore && props.character.lore[props.lore];
if (isLore) {
  name = (props.lore ?? '');
  attrEntry = props.character.lore[props.lore]!;
} else if (props.attribute == Attribute.Attacks && props.weapon) {
  name = props.weapon.name;
  attribute = props.weapon.attribute;
  attrEntry = getAttackMods(props.character, props.weapon);
}

const abilityMod = attrEntry ? Util.abilityMod(
  props.character.scores.value[attrEntry.score],
) : 0;

const c = computed(() => {
  const [bonuses, penalties] = calculateMods(
    props.character,
    attribute,
    [{
      type: StatModType.Item,
      attrs: [attribute],
      amount: attrEntry.itemBonus,
    }],
    attrEntry.score
  );
  return { bonuses, penalties };
});

const displayedTotal = computed(() => {
  let displayedTotal =
    abilityMod + (attrEntry?.proficiency ?? 0) + (attrEntry?.level ?? 0);

  Object.values(c.value).forEach((m) => {
    Object.values(m).forEach((n) => {
      displayedTotal += n;
    });
  });
  attrEntry.custom.entries.forEach(([k, e]) => displayedTotal += e.value);
  return displayedTotal;
});

const actualTotal = computed(() => {
  return applyMods(
    props.character,
    attribute,
    attrEntry
  );
});

const buffClass = computed(() => {
  return (displayedTotal.value < attrEntry.total
    ? 'de'
    : '') +
    (displayedTotal.value != attrEntry.total
      ? 'buffed'
      : '');
});

const enabled = attrEntry.conditionals.length > 0;
</script>
