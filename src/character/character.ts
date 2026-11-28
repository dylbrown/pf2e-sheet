import { capitalize, Reactive, reactive } from 'vue';
import Abilities from './abilities';
import {
  Weapon,
  Item,
  Builder,
  Rune,
  Scores,
  Attributes,
  ArbitraryAttributes,
  DamageInstance,
  CharacterContext,
  attacks,
  WeaponSpecialization,
  Companion,
  CustomBonuses,
} from './model';
import {
  Proficiency,
  Attribute,
  Score,
  attrScore,
  skills,
  weaponsAndArmor,
  Trait,
  sfSkills,
  Source,
} from './model';
import Spells from './spells';
import * as Wanderer from './wanderers-requests';
import * as Util from './util';
import { Condition, ConditionData, ModEffect } from './modifiers';

type NumbersOfType = { [type: string]: number };

export class Character {
  remaster = false;
  starfinder = false;
  id = -1;
  name = 'Dave';
  level = 0;
  size = 'Medium';
  traits = Array<Trait>();
  senses = Array<string>();
  languages = Array<string>();
  scores: Scores;
  speed: NumbersOfType = { '': 25 };
  hp = 69;
  immunities: NumbersOfType = {};
  resistances: NumbersOfType = {};
  weaknesses: NumbersOfType = {};
  ac = 23;
  combat = {
    armor: {
      proficiency: Proficiency.Trained,
      ac: 0,
      dexCap: 0,
    },
    shield: {
      proficiency: Proficiency.Trained,
      ac: 0,
    },
    attacks: Array<Weapon>(),
    weapon_groups: {} as ArbitraryAttributes,
    armor_groups: {} as ArbitraryAttributes,
    weapon_specialization: WeaponSpecialization.None,
  };
  attributes: Attributes;
  lore: ArbitraryAttributes = {};
  items = Array<Item>();
  totalBulk = 0;
  bulkLimitBonus = 0;
  money = 0;
  abilities = new Abilities();
  spells = new Spells();
  modifiers: Reactive<ModEffect[]>;
  conditions: Reactive<{ [key in Condition]?: ConditionData }>;

  constructor() {
    this.scores = { value: {}, history: {} } as Scores;
    this.attributes = {} as Attributes;
    Object.values(Score).forEach((s) => (this.scores.history[s as Score] = []));
    Object.values(Score).forEach((s) => (this.scores.value[s as Score] = 10));
    Object.values(Attribute).forEach((a) => {
      if (isNaN(a as number)) return;
      this.attributes[a as Attribute] = {
        total: 0,
        score: attrScore[Attribute[a as Attribute]] as Score,
        itemBonus: 0,
        level: 0,
        proficiency: Proficiency.Untrained,
        custom: new CustomBonuses(),
        conditionals: [],
      };
    });
    this.conditions = reactive({});
    this.modifiers = reactive([]);
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */

  load(data: any, dataAlt?: any, parent?: Character): Array<Promise<void>> {
    if (parent?.remaster) {
      return this.loadRemaster(data, dataAlt, parent);
    }
    switch (data.version) {
      case 3:
        return this.loadLegacy(data);
      case 4:
        return this.loadRemaster(data);
      default:
        alert('Version not supported!');
    }
    return [];
  }

  protected context?: CharacterContext;
  protected loadRemaster(data: any, dataAlt?: any, parent?: Character) {
    this.remaster = true;
    this.starfinder = parent
      ? parent.starfinder
      : data.character.content_sources.enabled.includes(276);
    Source.bank.build(data.content.all_sources);
    Source.bank.build([
      { name: 'None', id: -1, description: 'No source provided' },
    ]);
    Trait.bank.build(data.content.all_traits);
    this.id = data.id ?? -1;
    this.name = data.character?.name ?? data.name ?? '';
    this.level = data.character?.level ?? 0;
    const varLevel =
      data.content?.raw_data_dump?.variables?.LEVEL?.value ?? this.level;
    if (varLevel > 20 || varLevel < 1) {
      // Special exception for if people have done weird things with level
      this.level = varLevel;
    }

    this.context = {
      ceil: Math.ceil,
      floor: Math.floor,
      max: Math.max,
      min: Math.min,
      level: this.level,
    };

    this.size = data.content?.size ?? '';
    this.traits = (data.content?.character_traits ?? []).map(
      (e: { id: number }) => Trait.bank.get(e.id),
    );

    // Ability Scores
    for (let i = 0; i < 6; i++) {
      const score = i as Score;
      const key = 'ATTRIBUTE_' + Score[score].substring(0, 3).toUpperCase();
      const entry = data.content?.attributes[key];
      if (!entry) continue;
      this.scores.value[score] = 10 + 2 * entry.value + (entry.partial ? 1 : 0);
      for (const entry of data.content.raw_data_dump.history[key] ?? []) {
        this.scores.history[score].push(
          `${Util.signed(entry.to.value)}${entry.to.partial ? '.5' : ''} from ${entry.source}`,
        );
      }
      this.context[key] = Util.abilityMod(this.scores.value[score]);
      this.context[key.toLowerCase()] = Util.abilityMod(
        this.scores.value[score],
      );
    }

    // Senses
    for (const senseType of Object.values(data.content?.senses ?? [])) {
      for (const sense of senseType as Array<any>) {
        const senseName = sense.sense?.name ?? '';
        if (senseName.length == 0 || senseName == 'Hearing') continue;
        this.senses.push(senseName);
      }
    }

    this.languages = (data.content?.languages ?? []).map((lang: string) =>
      capitalize(lang.toLowerCase().replaceAll(' (playtest)', 'ᴾ')),
    );

    // Speed
    (data.content?.speeds ?? []).forEach((speed: any) => {
      const name: string = speed.name.replaceAll(/SPEED_?/gi, '');
      if (speed.value.value == 0) return;
      this.speed[name] = speed.value.total;
    });
    this.ac = data.content?.ac ?? 0;

    // Armor
    this.combat.armor.ac =
      data.content?.armor_item?.item?.meta_data?.ac_bonus ?? 0;
    this.combat.armor.ac +=
      data.content?.armor_item?.item?.meta_data?.runes.potency ?? 0;
    this.combat.armor.dexCap =
      data.content?.armor_item?.item?.meta_data?.dex_cap ?? 0;

    // Shield
    this.combat.shield.ac =
      data.content?.shield_item?.item?.meta_data?.ac_bonus ?? 0;
    this.hp = data.content?.max_hp ?? 0;

    const addDamageEffect = (s: string, e: NumbersOfType) => {
      const info = s.split(',');
      if (!info[0] || !info[1]) return;
      e[info[0].trim()] = parseInt(info[1]);
    };

    // Immunities, Resistances, Weaknesses
    data.content.raw_data_dump.variables.IMMUNITIES.value.forEach((s: string) =>
      addDamageEffect(s, this.immunities),
    );
    data.content.raw_data_dump.variables.RESISTANCES.value.forEach(
      (s: string) => addDamageEffect(s, this.resistances),
    );
    data.content.raw_data_dump.variables.WEAKNESSES.value.forEach((s: string) =>
      addDamageEffect(s, this.weaknesses),
    );

    this.setProficiency(data, Attribute.Perception);
    this.setProficiency(data, Attribute.Fortitude, 'SAVE_FORT', true);
    this.setProficiency(data, Attribute.Reflex, 'SAVE_');
    this.setProficiency(data, Attribute.Will, 'SAVE_');
    (this.starfinder ? sfSkills : skills).forEach((s) =>
      this.setProficiency(data, s, 'SKILL_'),
    );
    const nonSpellAttackRolls =
      data.content?.raw_data_dump?.bonuses?.NON_SPELL_ATTACK_ROLLS_BONUS ?? [];
    const attackRolls =
      data.content?.raw_data_dump?.bonuses?.ATTACK_ROLLS_BONUS ?? [];
    for (const entry of [...nonSpellAttackRolls, ...attackRolls]) {
      this.attributes[Attribute.Attacks].custom.append(
        entry.type ?? '',
        parseInt(entry.value ?? '0'),
        entry.source ?? '',
      );
    }
    Object.entries(weaponsAndArmor).forEach(([k, v]) =>
      this.setProficiency(data, v, k, true),
    );
    Object.entries(attacks).forEach(
      ([_k, v]) =>
        (this.attributes[v].itemBonus = Math.max(
          this.attributes[v].itemBonus,
          this.attributes[Attribute.Attacks].itemBonus,
        )),
    );
    const armorCategory = data.content?.armor_item?.item?.meta_data?.category;
    if (armorCategory) {
      const attributeName = armorCategory.startsWith('un')
        ? 'UNARMORED_DEFENSE'
        : armorCategory.toUpperCase() + '_ARMOR';
      if (weaponsAndArmor[attributeName])
        this.combat.armor.proficiency =
          this.attributes[
            weaponsAndArmor[attributeName] as Attribute
          ].proficiency;
    }

    // Lores + Weapon Groups
    const GROUPS: [string, string, ArbitraryAttributes][] = [
      ['SKILL_LORE_', ' Lore', this.lore],
      ['ARMOR_GROUP_', ' Armors', this.combat.armor_groups],
      ['WEAPON_GROUP_', ' Weapons', this.combat.weapon_groups],
    ];
    for (const [a, e] of Object.entries(data.content?.proficiencies)) {
      for (const [prefix, suffix, storage] of GROUPS) {
        if (a.startsWith(prefix) && a.charAt(prefix.length) != '_') {
          const entry: any = e;
          storage[
            capitalize(
              a.substring(prefix.length).replaceAll('_', ' ').toLowerCase(),
            ) + suffix
          ] = {
            proficiency: entry?.parts?.profValue as Proficiency,
            total: parseInt(entry?.total ?? '0'),
            itemBonus: entry.parts.breakdown.bonusValue ?? 0,
            score: Util.getScore(
              data.content.raw_data_dump.variables[
                a
              ].value.attribute?.substring('ATTRIBUTE_'.length) ?? '',
            ),
            level: entry.parts.level ?? 0,
            custom: new CustomBonuses(),
            conditionals: entry.parts.breakdown.conditionals ?? [],
          };
        }
      }
    }

    // Weapon Specialization
    if (
      data.content.raw_data_dump.variables.WEAPON_SPECIALIZATION_GREATER.value
    ) {
      this.combat.weapon_specialization = WeaponSpecialization.Greater;
    } else if (
      data.content.raw_data_dump.variables.WEAPON_SPECIALIZATION.value
    ) {
      this.combat.weapon_specialization = WeaponSpecialization.Yes;
    }

    // Weapons
    const attackMap = new Map<string, Builder<Weapon>>();
    for (const entry of data?.content?.weapons ?? []) {
      const b = new Weapon.WBuilder();
      let attribute = Attribute.UnarmedAttacks;
      for (const [k, v] of Object.entries(weaponsAndArmor)) {
        if (
          k
            .toLowerCase()
            .startsWith(entry.item.meta_data.category.toLowerCase())
        ) {
          attribute = v;
          break;
        }
      }
      const potency = Math.max(
        entry.item.meta_data.runes.potency ?? 0,
        entry.item.meta_data.attack_bonus ?? 0,
      );
      b.partial = {
        name: entry.item.name,
        id: entry.item.id,
        instanceID: entry.id,
        count: -1,
        weight: '',
        attack: parseInt(entry.stats.attack_bonus.total[0]),
        hands: entry.item.hands,
        traits: Trait.bank.map(entry.item.traits),
        weapon: true,
        description: entry.item.description,
        source: Source.bank.get(entry.item.content_source_id),
        range: entry.item.meta_data.range ?? undefined,
        reload: entry.item.meta_data.reload ?? undefined,
        potency: potency,
        striking: entry.item.meta_data.runes.striking ?? 0,
        extraDamage: entry.stats.damage.extra ?? '',
        extraDamageFull: entry.item.meta_data.damage.extra ?? '',
        attribute: attribute,
        group: entry.item.meta_data.group,
      };
      if (b.partial.potency == 10) {
        // Weird mythic special case
        b.partial.potency = 4;
      }
      if (b.partial.striking == 10) {
        // Weird mythic special case
        b.partial.striking = 4;
      }
      b.partial.damage = new DamageInstance(
        entry.stats.damage.bonus.total,
        entry.stats.damage.damageType,
        entry.stats.damage.dice.toString(),
        entry.stats.damage.die,
      );
      const runes: Array<Rune> = [];
      for (const propRune of entry.item?.meta_data?.runes?.property ?? []) {
        const dmg = propRune.rune.meta_data.damage;
        runes.push(
          new Rune(
            0,
            dmg.damageType,
            dmg.dice,
            dmg.die,
            propRune.rune.name,
            Util.parseDescription(propRune.rune.description),
          ),
        );
      }
      b.partial.runes = runes;
      if (entry.item.meta_data.starfinder) {
        b.partial.capacity = entry.item.meta_data.starfinder.capacity;
        b.partial.usage = entry.item.meta_data.starfinder.usage;
      }
      const attack = b.build();
      if (!attack) {
        console.log(b.partial.name + ' failed to build!');
        console.log(entry);
        continue;
      }
      attackMap.set(attack.name, b);
      this.combat.attacks.push(attack);
    }

    // Inventory
    for (const entry of data?.content?.inventory_flat ?? []) {
      if (
        entry.item.name.includes('Improvised') ||
        entry.item.name.includes('Fist')
      )
        continue;
      const wb: Builder<Weapon> | undefined = attackMap.get(entry.name);
      if (wb) {
        wb.partial.id = entry.item.id;
        wb.partial.count = Number(entry.item.meta_data.quantity);
        wb.partial.weight = entry.item.bulk ?? '';
        this.items.push(wb.build());
      } else {
        const b = new Item.Builder();
        b.partial = {
          name: entry.item.name,
          id: entry.item.id,
          instanceID: entry.id,
          count: Number(entry.item.meta_data.quantity),
          weight: entry.item.bulk ?? '',
          traits: Trait.bank.map(entry.item.traits),
          weapon: false,
          description: Util.parseDescription(entry.item.description),
          source: Source.bank.get(entry.item.content_source_id),
        };
        this.items.push(b.build());
        for (const foundryRule of entry.item.meta_data.foundry.rules ?? []) {
          if (foundryRule.selector == 'impulse-attack-roll') {
            const entry = this.attributes[Attribute.ImpulseAttacks];
            const impulseBonus = Math.max(entry.itemBonus, foundryRule.value);
            entry.itemBonus = impulseBonus;
          }
        }
      }
    }

    // Bulk
    this.totalBulk = data.content.total_bulk;
    this.bulkLimitBonus =
      data.content.raw_data_dump.variables.BULK_LIMIT_BONUS?.value ?? 0;

    // Money
    const coins = data.character?.inventory?.coins ?? undefined;
    this.money = coins
      ? coins.pp * 100 + coins.gp * 10 + coins.sp + coins.cp / 10.0
      : 0;

    // Variables for context
    for (const [key, e] of Object.entries(
      data.content.raw_data_dump.variables,
    )) {
      const entry = e as any;
      if (entry && entry.value && entry.type == 'num')
        this.context[key] = Number(entry.value);
    }

    this.setProficiency(data, Attribute.ClassDC, 'CLASS_DC', true);
    if (data.content.raw_data_dump.variables.CLASS_DC?.value?.attribute) {
      this.attributes[Attribute.ClassDC].score = Util.getScore(
        data.content.raw_data_dump.variables.CLASS_DC.value.attribute.substring(
          'ATTRIBUTE_'.length,
        ),
      );
    }
    this.context.CLASS_DC = this.attributes[Attribute.ClassDC].total;
    this.abilities.loadRemaster(
      data.content.feats_features,
      data.character?.operation_data?.selections ??
        dataAlt.operation_data?.selections ??
        {},
      this.context,
    );
    return Array<Promise<void>>();
  }

  protected setProficiency(
    data: any,
    attribute: Attribute,
    prefix = '',
    prefixOnly = false,
  ) {
    const proficiencies = data.content?.proficiencies;
    if (!proficiencies) return;
    const key = prefixOnly
      ? prefix
      : prefix + Attribute[attribute].toUpperCase();
    this.attributes[attribute].total = parseInt(proficiencies[key].total ?? 0);
    this.attributes[attribute].level = proficiencies[key].parts?.level ?? 0;
    this.attributes[attribute].itemBonus =
      proficiencies[key].parts?.breakdown?.bonusValue ?? 0;
    this.attributes[attribute].proficiency = (proficiencies[key].parts
      ?.profValue ?? 0) as Proficiency;

    // Track custom operation changes if they're at least the nice kind for now
    for (const o of data.character?.custom_operations?.filter(
      (o: any) => o.type == 'addBonusToValue' && o.data?.variable == key,
    ) ?? []) {
      const value = parseInt(o.data.value);
      if (!value) continue;
      this.attributes[attribute].custom.append(o.data.type, value, 'Custom');
    }

    this.attributes[attribute].conditionals =
      proficiencies[key].parts?.breakdown.conditionals ?? [];
  }

  protected loadLegacy(data: any) {
    return Array<Promise<void>>();
  }
}

export default class PCharacter extends Character {
  player = '';
  ancestry = 'Stickytongue Tomato';
  background = 'Potato';
  class = 'Tuber';
  deity = '';
  alignment = 'LN';
  companions = Array<Character>();

  constructor() {
    super();
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */

  protected override loadRemaster(data: any, dataAlt?: any) {
    super.loadRemaster(data, dataAlt);
    if (!this.context) return [];

    // Ancestry & Heritage name
    this.ancestry = data.character?.details?.ancestry?.name.replaceAll(
      ' (Playtest)',
      '',
    );
    const heritages = data.content?.feats_features?.heritages;
    if (heritages && heritages[0] && heritages[0].name) {
      this.ancestry = heritages[0].name.includes(this.ancestry)
        ? heritages[0].name
        : heritages[0].name + ' ' + this.ancestry;
    }

    this.background = data.character?.details?.background?.name ?? '';
    this.class = data.character?.details?.class?.name ?? '';
    this.spells.loadRemaster(
      data.content,
      this.class,
      this.context,
      Util.abilityMod(this.scores.value[Score.Charisma]),
      this.abilities,
    );

    let i = 0;
    for (const e of data.content.companions ?? []) {
      const c = new Character();
      c.load(e, data.character.companions.list[i++], this);
      this.companions.push(c);
    }

    return [];
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  protected override loadLegacy(data: any) {
    const promises: Array<Promise<void>> = [];
    this.name = data.character?.name ?? '';
    this.level = data.character?.level ?? 0;
    this.ancestry = data.character?._heritage?.name;
    if (!this.ancestry.includes(data.character?._ancestry.name)) {
      this.ancestry += ' ' + data.character?._ancestry.name;
    }
    this.background = data.character?._background?.name ?? '';
    this.class = data.character?._class?.name ?? '';
    const info: any = JSON.parse(data.stats?.generalInfo);
    this.size = info?.size ?? '';
    const traits = info?.traits;
    if (traits instanceof Array)
      this.traits = traits.map((trait) => Trait.bank.dummy(trait));
    parseAndSet(
      data.stats?.totalAbilityScores,
      'Score',
      (k, v) =>
        (this.scores.value[Object.values(Score).indexOf(k) as Score] = v),
    );

    if (data.build?.senses instanceof Array) {
      for (const entry of data.build.senses) {
        this.senses.push(entry.value.name);
      }
    }
    if (data.build?.languages instanceof Array) {
      for (const entry of data.build.languages) {
        this.languages.push(entry.value.name);
      }
    }
    this.speed = data.stats?.totalSpeed ?? 0;
    this.attributes[Attribute.ClassDC].total = data.stats?.totalClassDC ?? 0;
    this.ac = data.stats?.totalAC ?? 0;
    this.hp = data.stats?.maxHP ?? 0;
    this.attributes[Attribute.Perception].total =
      data.stats?.totalPerception ?? 0;
    const setAttribute = (k: string, v: number) => {
      if (k.includes('Lore')) {
        this.lore[k] = {
          proficiency: 0,
          total: v,
          itemBonus: 0,
          level: 0,
          score: Score.Intelligence,
          custom: new CustomBonuses(),
          conditionals: [],
        };
      } else {
        this.attributes[
          Object.values(Attribute).indexOf(k) as Attribute
        ].total = v;
      }
    };
    parseAndSet(data.stats?.totalSkills, 'Bonus', setAttribute);
    parseAndSet(data.stats?.totalSaves, 'Bonus', setAttribute);

    for (const [a, prof] of Object.entries(data.profs)) {
      const proficiency: Proficiency = Util.getProficiency(
        prof ? prof.toString() : '',
      );
      if (a.includes('Lore')) {
        if (this.lore[a]) {
          this.lore[a].proficiency = proficiency;
        } else {
          this.lore[a] = {
            proficiency: proficiency,
            total:
              Number(proficiency) +
              this.level +
              Math.floor((this.scores.value[Score.Intelligence] - 10) / 2),
            itemBonus: 0,
            score: Score.Intelligence,
            level: proficiency != Proficiency.Untrained ? this.level : 0,
            custom: new CustomBonuses(),
            conditionals: [],
          };
        }
        continue;
      }
      const attr: Attribute = Object.values(Attribute).indexOf(
        a.replaceAll('_', ''),
      ) as Attribute;
      if ((attr as number) == -1) continue;
      this.attributes[attr].proficiency = proficiency;
      this.attributes[attr].itemBonus =
        this.attributes[attr].total -
        this.level -
        proficiency -
        Math.floor((this.scores.value[this.attributes[attr].score] - 10) / 2);
    }
    const attackMap = new Map<string, Builder<Weapon>>();
    const itemBuilders: Array<Builder<Item>> = [];
    const itemPromises: Array<Promise<void>> = [];

    const attacks: any = JSON.parse(data.stats?.weapons);
    if (attacks instanceof Array) {
      for (const entry of attacks) {
        if (entry.Name.includes('Improvised') || attackMap.has(entry.Name))
          continue;
        const wb = new Weapon.WBuilder();
        wb.partial = {
          name: entry.Name,
          id: -1,
          instanceID: '',
          count: -1,
          weight: '',
          attack: parseInt(entry.Bonus),
          damage: DamageInstance.parseFromString(entry.Damage),
          hands: '0',
          traits: [],
          weapon: true,
          description: '',
          source: Source.None,
        };
        if (wb.partial.name) attackMap.set(wb.partial.name, wb);
        itemBuilders.push(wb);
      }
    }
    if (data.invItems instanceof Array) {
      for (const entry of data.invItems) {
        if (entry.name.includes('Improvised') || entry.name.includes('Fist'))
          continue;
        const wb = attackMap.get(entry.name);
        let b: Builder<Item> | undefined = wb;
        if (b) {
          b.partial.id = entry.itemID;
          b.partial.count = Number(entry.quantity);
          b.partial.weight = entry.bulk > 0 ? entry.bulk : 0;
        } else {
          b = new Item.Builder();
          b.partial = {
            name: entry.name,
            id: entry.itemID,
            instanceID: '',
            count: Number(entry.quantity),
            weight: entry.bulk > 0 ? entry.bulk : 0,
            traits: [],
            weapon: false,
            description: Util.parseDescription(entry.description),
            source: Source.None,
          };
        }
        if (wb) {
          // Rune Check
          for (let i = 1; i <= 4; i++) {
            const key = 'propRune' + i + 'ID';
            if (entry[key]) {
              itemPromises.push(Wanderer.loadRune(wb, entry[key]));
            }
          }
        }
        itemPromises.push(Wanderer.loadItem(b));
      }
    }
    promises.push(...itemPromises);
    promises.push(
      Promise.all(itemPromises).then(() => {
        this.items.push(...itemBuilders.map((b) => b.build()));
        this.combat.attacks.push(...attackMap.values().map((wb) => wb.build()));
      }),
    );
    const metaData = {
      spells: new Array<any>(),
      class_features: new Array<any>(),
    };
    for (const entry of data.metaData) {
      switch (entry.source) {
        case 'spellCastingType':
        case 'spellKeyAbilities':
        case 'spellLists':
        case 'spellSlots':
        case 'focusSpell':
        case 'focusPoint':
        case 'innateSpell':
          metaData.spells.push(entry);
          break;
        case 'classChoice':
          metaData.class_features.push(entry);
      }
    }
    promises.push(
      ...this.abilities.loadLegacy(data, metaData.class_features, this.level),
    );
    promises.push(...this.spells.loadLegacy(data, metaData.spells));

    for (const list of this.spells.lists) {
      if (!list.attack_attr || list.attack_attr.valueOf() == -1) continue;
      // Attack
      const attack_prof = this.attributes[list.attack_attr].proficiency;
      if (attack_prof != Proficiency.Untrained) list.attack += this.level;
      list.attack += attack_prof;
      list.attack += Math.floor((this.scores.value[list.score] - 10) / 2) ?? 0;
      // DC
      if (!list.dc_attr || list.dc_attr.valueOf() == -1) continue;
      const dc_prof = this.attributes[list.dc_attr].proficiency;
      if (dc_prof != Proficiency.Untrained) list.dc += this.level;
      list.dc += dc_prof;
      list.dc += Math.floor((this.scores.value[list.score] - 10) / 2) ?? 0;
    }

    return promises;
  }
}

function parseAndSet(
  data: string,
  valName: string,
  set: (key: string, val: number) => void,
) {
  const scores: any = JSON.parse(data);
  if (scores instanceof Array) {
    for (const entry of scores) {
      set(entry.Name, Number(entry[valName]));
    }
  }
}
