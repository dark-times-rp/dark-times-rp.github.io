/* === REQUESTS_HUB_RUNTIME_START === */
(function() {
    const RT_GM_KEY_STORAGE = 'dt_requests_gm_secret_key';
    const RT_DEMO_MODE_STORAGE = 'dt_requests_demo_mode';
    const RT_DEMO_DB_STORAGE = 'dt_requests_demo_db_v2';
    const RT_SESSION_CODE_KEY = 'dt_requests_player_code';
    const RT_SELL_RATE = 0.35;

    const RT_SLOT_LABELS = {
        head: 'Голова',
        armor: 'Броня',
        ranged: 'Оружие дальнего боя',
        melee: 'Оружие ближнего боя',
        belt: 'Пояс',
        artifact: 'Артефакт / Устройство',
        ship: 'Корабль',
        companion: 'Спутник',
        service: 'Услуга цеха',
        other: 'Прочее (инвентарь)'
    };
    const RT_EQUIP_SLOTS = ['head', 'armor', 'ranged', 'melee', 'belt', 'artifact'];

    const RT_STAT_LABELS = {
        strength: 'Физ. сила', agility: 'Ловкость', toughness: 'Стойкость', speed: 'Скорость',
        intellect: 'Интеллект', endurance: 'Выносливость', accuracy: 'Меткость', piloting: 'Пилотирование', force: 'Сила',
        melee: 'Холодное', vibro: 'Виброоружие', stealth: 'Маскировка', perception: 'Внимание',
        lightArmor: 'Лёгкая броня', mediumArmor: 'Средняя броня', heavyArmor: 'Тяжёлая броня',
        repair: 'Ремонт', persuasion: 'Убеждение', lockpick: 'Взлом', hacking: 'Хакерство',
        medicine: 'Лечение', engineering: 'Конструирование', blaster: 'Бластер', rifles: 'Винтовки',
        heavyWeapons: 'Тяж. вооружение', planetaryVeh: 'Планетарная тех.', fighters: 'Истребители',
        transports: 'Транспортники', capitalShips: 'Крейсера', lightsaber: 'Свет. оружие',
        fencing: 'Фехтование', forcePowers: 'Способности Силы'
    };

    const RT_CREDIT_CHANNELS = [
        { id: 'supply',   label: '🎒 Снабжение и книги' },
        { id: 'workshop', label: '🔧 Инженерный цех' },
        { id: 'factions', label: '⚔️ Арсеналы фракций' },
        { id: 'shadow',   label: '💀 Чёрный рынок' },
        { id: 'gr75',     label: '🛸 Борт GR-75' }
    ];

    const rtState = {
        open: false,
        viewMode: 'player',   // 'player' | 'gm'
        playerTab: 'shop',    // 'shop' | 'holonet' | 'equip' | 'sell' | 'history'
        gmTab: 'queue',       // 'queue' | 'codes' | 'settings'
        gmQueueFilter: 'pending', // 'pending' | 'gr75' | 'all'
        loading: false,
        authCode: '',
        playerDossierId: '',
        playerRequests: [],
        gmCodes: [],
        gmRequests: [],
        revealedCodes: {},
        // Credit Shop
        shopChannel: 'supply',
        shopSub: 'all',
        shopSearch: '',
        shopOnlyRatingOk: false,
        cart: {}, // { itemId: qty }
        shopComment: '',
        // HoloNet Shop (Referral Points)
        holoSub: 'all',
        holoSearch: '',
        holoCart: {}, // { itemId: qty }
        holoComment: '',
        // Equipment (Hero + Companions)
        equipTargetId: '',
        equipSlotFilter: 'all',
        equipDraft: null,
        equipComment: '',
        // Sell (35% + Unique GM pricing, HoloNet blocked)
        sellSelectedIds: {},
        sellShowEquipped: true,
        sellComment: '',
        // GM drafts
        gmPriceDrafts: {},
        gmCommentDrafts: {}
    };

    function rtEsc(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function rtNormName(s) {
        return String(s || '').toLowerCase()
            .replace(/ё/g, 'е')
            .replace(/[«»"'`.,:;!?()—–-]/g, ' ')
            .replace(/\s+/g, ' ').trim();
    }

    function rtParseCredits(v) {
        const cleaned = String(v === undefined || v === null ? '0' : v).replace(/[^\d-]/g, '');
        const n = parseInt(cleaned, 10);
        return isNaN(n) ? 0 : n;
    }

    function rtFormatCredits(n) {
        const num = Math.round(Number(n) || 0);
        const sign = num < 0 ? '-' : '';
        return sign + String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }

    function rtParseIntSafe(v) {
        const m = String(v === undefined || v === null ? '0' : v).match(/-?\d+/);
        return m ? parseInt(m[0], 10) : 0;
    }

    function rtIsAdmin() {
        try { return Boolean(typeof adminState === 'object' && adminState && adminState.isAdmin); }
        catch (e) { return false; }
    }

    function rtMarkDirty() {
        try {
            if (typeof markCmsDirty === 'function') markCmsDirty();
            else if (typeof adminState === 'object' && adminState) adminState.dirty = true;
            if (typeof render === 'function') render();
        } catch (e) {}
    }

    function rtEnsureCmsContainers() {
        if (typeof CMS_DATA !== 'object' || !CMS_DATA) return;
        if (!CMS_DATA.requestsConfig || typeof CMS_DATA.requestsConfig !== 'object') {
            CMS_DATA.requestsConfig = { scriptUrl: '' };
        }
        if (!Array.isArray(CMS_DATA.dossiers)) CMS_DATA.dossiers = [];
    }

    function rtGetScriptUrl() {
        rtEnsureCmsContainers();
        return String((CMS_DATA.requestsConfig && CMS_DATA.requestsConfig.scriptUrl) || '').trim();
    }

    function rtGetGmKey() {
        try { return localStorage.getItem(RT_GM_KEY_STORAGE) || ''; } catch (e) { return ''; }
    }

    function rtIsDemoMode() {
        // Демо-режим работает только для админа при явном включении или отсутствии URL
        if (!rtIsAdmin()) return false;
        try {
            const flag = localStorage.getItem(RT_DEMO_MODE_STORAGE);
            if (flag === '1') return true;
            if (flag === '0') return false;
            return !rtGetScriptUrl();
        } catch (e) {
            return !rtGetScriptUrl();
        }
    }

    function rtToast(msg, isErr) {
        const old = document.getElementById('rtToastEl');
        if (old) old.remove();
        const el = document.createElement('div');
        el.id = 'rtToastEl';
        el.className = 'rt-toast' + (isErr ? ' err' : '');
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(function() { if (el.parentNode) el.remove(); }, 4200);
    }

    function rtGenCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const pick = function(len) {
            let res = '';
            const arr = new Uint8Array(len);
            if (window.crypto && window.crypto.getRandomValues) {
                window.crypto.getRandomValues(arr);
                for (let i = 0; i < len; i++) res += chars[arr[i] % chars.length];
            } else {
                for (let i = 0; i < len; i++) res += chars[Math.floor(Math.random() * chars.length)];
            }
            return res;
        };
        return 'DT-' + pick(4) + '-' + pick(4);
    }

    // ==================== FACTION ACCESS LOGIC ====================
    function rtGetPlayerFactionGroup(dos) {
        if (!dos) return 'neutral';
        const pr = String(dos.parentRoute || '').toLowerCase();
        const fn = String(dos.factionName || '').toLowerCase();
        if (pr.indexOf('empire') !== -1 || fn.indexOf('импери') !== -1) return 'empire';
        if (pr.indexOf('rebellion') !== -1 || pr.indexOf('alliance') !== -1 || fn.indexOf('альянс') !== -1) return 'rebellion';
        if (pr.indexOf('syndicate') !== -1 || /синдикат|чёрн|черн|багров|хатт|пайк|занн/.test(fn)) return 'syndicate';
        return 'neutral';
    }

    function rtGetChannelAccess(channelId, playerDos) {
        const grp = rtGetPlayerFactionGroup(playerDos);
        if (channelId === 'factions') {
            if (grp !== 'empire' && grp !== 'rebellion') {
                return { allowed: false, reason: 'Арсеналы Империи и Альянса закрыты для нейтралов и синдикатов — используйте Чёрный рынок или Борт GR-75.' };
            }
        }
        if (channelId === 'shadow') {
            if (grp === 'empire' || grp === 'rebellion') {
                return { allowed: false, reason: 'Чёрный рынок закрыт для регулярных сил Империи и Альянса — используйте Арсенал своей фракции.' };
            }
        }
        return { allowed: true, reason: '' };
    }

    function rtGetItemFactionAccess(item, playerDos) {
        const grp = rtGetPlayerFactionGroup(playerDos);
        if (item.channel === 'factions') {
            if (item.sub === 'imp_30' || item.sub === 'imp_60') {
                if (grp !== 'empire') return { allowed: false, reason: 'Только для Галактической Империи' };
            } else if (item.sub === 'reb_30' || item.sub === 'reb_60') {
                if (grp !== 'rebellion') return { allowed: false, reason: 'Только для Альянса' };
            } else if (item.sub === 'common_t2_t3') {
                if (grp !== 'empire' && grp !== 'rebellion') return { allowed: false, reason: 'Только для Империи и Альянса' };
            }
        }
        if (item.channel === 'shadow') {
            if (grp === 'empire' || grp === 'rebellion') {
                return { allowed: false, reason: 'Только для нейтралов и синдикатов' };
            }
        }
        return { allowed: true, reason: '' };
    }

    // ==================== PARSE LIVE TRADE_CATALOG_V6 (ALL 6 CHANNELS) ====================
    function rtParseSlotFromStats(statsStr, nameStr, sub) {
        const st = String(statsStr || '');
        const nm = String(nameStr || '');
        if (sub === 'services') return 'service';
        const slotM = st.match(/Слот:\s*([^·;\n]+)/i);
        const sVal = slotM ? slotM[1].trim() : '';
        if (/Голова|Шлем/i.test(sVal)) return 'head';
        if (/Броня/i.test(sVal)) return 'armor';
        if (/Дальний|Ближний\/дальний/i.test(sVal)) return 'ranged';
        if (/Ближний|Световое/i.test(sVal)) return 'melee';
        if (/Пояс/i.test(sVal)) return 'belt';
        if (/Артефакт/i.test(sVal)) return 'artifact';
        if (/Корабль/i.test(sVal)) return 'ship';
        if (/Спутник/i.test(sVal)) return 'companion';

        // В части карточек нет слова «Слот:», но в сегментах через «·» указано напрямую: Голова / Броня / Дальний бой / Ближний бой
        const parts = st.split('·').map(function(p) { return p.trim(); });
        for (let i = 0; i < parts.length; i++) {
            if (/^Голова$/i.test(parts[i])) return 'head';
            if (/^Броня$/i.test(parts[i])) return 'armor';
            if (/^Дальний бой$/i.test(parts[i])) return 'ranged';
            if (/^Ближний бой$/i.test(parts[i])) return 'melee';
            if (/^Пояс$/i.test(parts[i])) return 'belt';
            if (/^Артефакт$/i.test(parts[i])) return 'artifact';
        }
        if (/шлем|вычислительный чип/i.test(nm)) return 'head';
        if (/броня|доспех|костюм|покрытие|обшивка|жилет/i.test(nm)) return 'armor';
        if (/книга|голокрон|артефакт|камень ситов/i.test(nm)) return 'artifact';
        if (/пистолет|винтовк|карабин|пушка|гранатом[её]т|боукастер|бластер/i.test(nm)) return 'ranged';
        if (/меч|клинок|нож|копь[её]|пика|рапира|булава|посох|секира|мачете/i.test(nm)) return 'melee';
        if (/щит|медпак|аптечк|гранат|ранец|генератор|огнемет|огнемёт|дротик|зонд|крюк|прибор|система/i.test(nm)) return 'belt';
        return 'other';
    }

    function rtParseBonusesFromStats(statsStr, slot) {
        const st = String(statsStr || '');
        const dmgM = st.match(/Урон:\s*(\d+)/i);
        const defM = st.match(/Защита:\s*(\d+)/i);
        const modM = st.match(/Ячейки:\s*(\d+)/i);
        const dmg = dmgM ? dmgM[1] : '';
        const def = defM ? defM[1] : '';
        const modSlots = modM ? parseInt(modM[1], 10) : 0;

        const combatBonuses = {};
        if (def) combatBonuses.defense = parseInt(def, 10) || 0;
        if (dmg) {
            if (slot === 'melee') combatBonuses.meleeDmg = parseInt(dmg, 10) || 0;
            else combatBonuses.rangedDmg = parseInt(dmg, 10) || 0;
        }

        // Извлекаем statBonuses по словарю навыков
        const statAliases = [
            ['strength', /([+-]\d+)\s*(?:к\s+)?(?:физ\.?\s*сил[еы]|физической\s+силе)/gi],
            ['agility', /([+-]\d+)\s*(?:к\s+)?ловкости/gi],
            ['toughness', /([+-]\d+)\s*(?:к\s+)?стойкости/gi],
            ['speed', /([+-]\d+)\s*(?:к\s+)?скорости/gi],
            ['intellect', /([+-]\d+)\s*(?:к\s+)?интеллект[уа]?/gi],
            ['endurance', /([+-]\d+)\s*(?:к\s+)?выносливости/gi],
            ['accuracy', /([+-]\d+)\s*(?:к\s+)?меткости/gi],
            ['piloting', /([+-]\d+)\s*(?:к\s+)?пилотировани[юя]/gi],
            ['force', /([+-]\d+)\s*(?:к\s+)?силе(?![\s\w]*физ)/gi],
            ['stealth', /([+-]\d+)\s*(?:к\s+)?маскировк[еи]/gi],
            ['perception', /([+-]\d+)\s*(?:к\s+)?внимани[юя]/gi],
            ['persuasion', /([+-]\d+)\s*(?:к\s+)?убеждени[юя]/gi],
            ['lockpick', /([+-]\d+)\s*(?:к\s+)?взлом[уа]/gi],
            ['hacking', /([+-]\d+)\s*(?:к\s+)?хакерств[уа]/gi],
            ['medicine', /([+-]\d+)\s*(?:к\s+)?лечени[юя]/gi],
            ['blaster', /([+-]\d+)\s*(?:к\s+)?бластер[уам]?/gi],
            ['rifles', /([+-]\d+)\s*(?:к\s+)?винтовк[еам]+/gi],
            ['heavyWeapons', /([+-]\d+)\s*(?:к\s+)?тяж[её]л(?:ому|ого)?\s+(?:вооружени[юя]|оружи[юя])/gi],
            ['melee', /([+-]\d+)\s*(?:к\s+)?холодному\s+оружию/gi],
            ['vibro', /([+-]\d+)\s*(?:к\s+)?виброоружию/gi],
            ['lightsaber', /([+-]\d+)\s*(?:к\s+)?(?:владению\s+)?светов(?:ому|ым)\s+оружи(?:ю|ем)/gi],
            ['forcePowers', /([+-]\d+)\s*(?:к\s+)?способностям\s+силы/gi]
        ];
        const statBonuses = [];
        const seenStat = {};
        statAliases.forEach(function(pair) {
            const key = pair[0], rx = pair[1];
            let m;
            while ((m = rx.exec(st)) !== null) {
                const v = parseInt(m[1], 10);
                if (!isNaN(v) && v !== 0 && !seenStat[key]) {
                    seenStat[key] = true;
                    statBonuses.push({ stat: key, val: v });
                }
            }
        });

        // Извлекаем активные способности
        const grantedAbilities = [];
        const openM = st.match(/Открывает:\s*([^·\n]+)/i);
        if (openM) {
            openM[1].split(/,| и /i).forEach(function(a) {
                const clean = a.trim();
                if (clean && grantedAbilities.indexOf(clean) === -1) grantedAbilities.push(clean);
            });
        } else if (/Теневой контакт и Теневой удар/i.test(st)) {
            grantedAbilities.push('Теневой контакт', 'Теневой удар');
        }

        // Текст бонусов
        let bonusText = '';
        const bm = st.match(/Бонус:\s*([^·\n]+)/i);
        if (bm) bonusText = bm[1].trim();
        else {
            const plusParts = st.split('·').filter(function(p) { return /[+-]\d|Защита:|Урон:|Открывает:|Перезарядка:/i.test(p); });
            bonusText = plusParts.map(function(p) { return p.trim(); }).join(' · ');
        }
        return { damage: dmg, defense: def, modSlots: modSlots, statBonuses: statBonuses, combatBonuses: combatBonuses, grantedAbilities: grantedAbilities, bonusText: bonusText };
    }

    function rtBuildLiveShopCatalog() {
        const src = (typeof TRADE_CATALOG_V6 !== 'undefined' && Array.isArray(TRADE_CATALOG_V6)) ? TRADE_CATALOG_V6 : [];
        const list = [];

        src.forEach(function(raw) {
            const isHolo = raw.channel === 'holonet';
            const currency = isHolo ? 'referrals' : 'credits';
            const isGr75 = raw.channel === 'gr75';
            const isService = raw.channel === 'workshop' && raw.sub === 'services';

            // Разворачиваем табличные карточки в отдельные кликабельные товары/услуги
            if (Array.isArray(raw.tableRows) && raw.tableRows.length && Array.isArray(raw.tableHeaders)) {
                if (raw.id === 'gr_droids_tbl') {
                    raw.tableRows.forEach(function(row, rIdx) {
                        const reqStr = row[0] || '';
                        const name = row[1] || raw.name;
                        const statsStr = reqStr + ' · ' + (row[2] || '');
                        const priceNum = rtParseCredits(row[3] || '0');
                        const slot = /чип/i.test(name) ? 'head' : 'armor';
                        const parsed = rtParseBonusesFromStats(statsStr, slot);
                        list.push({
                            id: raw.id + '_' + rIdx,
                            baseRawId: raw.id,
                            channel: 'gr75',
                            sub: raw.sub || 'droids',
                            sub2: '',
                            cat: raw.cat || 'Броня Дроидов',
                            name: name,
                            desc: raw.desc || '',
                            stats: statsStr,
                            slot: slot,
                            currency: 'credits',
                            price: priceNum,
                            minRating: 0,
                            ratingLabel: 'По стоянке GR-75',
                            isGr75: true,
                            isService: false,
                            nonRefundable: false,
                            damage: parsed.damage,
                            defense: parsed.defense,
                            modSlots: parsed.modSlots,
                            bonusText: parsed.bonusText,
                            statBonuses: parsed.statBonuses,
                            combatBonuses: parsed.combatBonuses,
                            grantedAbilities: parsed.grantedAbilities
                        });
                    });
                    return;
                }

                // Таблицы Инженерного цеха (основные детали и услуги мастерской)
                raw.tableRows.forEach(function(row, rIdx) {
                    const rowLabel = row[0] || '';
                    const ratingM = rowLabel.match(/Рейтинг\s*(\d+)/i);
                    const minR = ratingM ? parseInt(ratingM[1], 10) : 0;
                    for (let cIdx = 1; cIdx < raw.tableHeaders.length; cIdx++) {
                        const colHeader = raw.tableHeaders[cIdx] || '';
                        const cellPrice = rtParseCredits(row[cIdx] || '0');
                        if (cellPrice <= 0) continue;
                        const itemName = isService
                            ? (raw.id === 'ws_srv_mod'
                                ? (rowLabel + ' — ' + colHeader)
                                : (raw.id === 'ws_srv_repair'
                                    ? ('Ремонт снаряжения (' + rowLabel + ')')
                                    : (raw.name.split('(')[0].trim() + ': ' + colHeader + ' [' + rowLabel + ']')))
                            : ('Основной компонент: ' + colHeader + ' (' + rowLabel + ')');
                        list.push({
                            id: raw.id + '_r' + rIdx + '_c' + cIdx,
                            baseRawId: raw.id,
                            channel: raw.channel,
                            sub: raw.sub || (isService ? 'services' : 'parts'),
                            sub2: '',
                            cat: raw.cat || 'Инженерный цех',
                            name: itemName,
                            desc: raw.desc || '',
                            stats: (isService ? 'Услуга мастерской · 0% риска' : 'Слот: Деталь для сборки (нужно 3 шт.)') + (minR ? ' · Рейтинг ' + minR + '+' : ''),
                            slot: isService ? 'service' : 'other',
                            currency: 'credits',
                            price: cellPrice,
                            minRating: isService ? 0 : minR,
                            ratingLabel: minR ? String(minR) : 'Любой',
                            isGr75: false,
                            isService: isService,
                            nonRefundable: false,
                            damage: '',
                            defense: '',
                            modSlots: 0,
                            bonusText: isService ? 'Услуга Инженерного цеха (укажите предмет в комментарии)' : 'Основной компонент для сборки',
                            statBonuses: [],
                            combatBonuses: {},
                            grantedAbilities: []
                        });
                    }
                });
                return;
            }

            // Обычная карточка товара
            const priceNum = rtParseCredits(raw.price || '0');
            const ratingStr = String(raw.rating || '');
            const minRating = /^\d+$/.test(ratingStr.trim()) ? parseInt(ratingStr.trim(), 10) : 0;
            const slot = rtParseSlotFromStats(raw.stats, raw.name, raw.sub);
            const parsed = rtParseBonusesFromStats(raw.stats, slot);

            list.push({
                id: raw.id,
                baseRawId: raw.id,
                channel: raw.channel,
                sub: raw.sub || 'all',
                sub2: raw.sub2 || '',
                cat: raw.cat || '',
                name: raw.name,
                desc: raw.desc || '',
                stats: raw.stats || '',
                slot: slot,
                currency: currency,
                price: priceNum,
                minRating: minRating,
                ratingLabel: ratingStr || (isHolo ? 'За очки реф.' : 'Любой'),
                isGr75: isGr75,
                isService: isService,
                nonRefundable: isHolo,
                damage: parsed.damage,
                defense: parsed.defense,
                modSlots: parsed.modSlots,
                bonusText: parsed.bonusText,
                statBonuses: parsed.statBonuses,
                combatBonuses: parsed.combatBonuses,
                grantedAbilities: parsed.grantedAbilities
            });
        });

        return list;
    }

    let rtCachedCatalog = null;
    function rtGetShopCatalog() {
        if (!rtCachedCatalog || !rtCachedCatalog.length) {
            rtCachedCatalog = rtBuildLiveShopCatalog();
        }
        return rtCachedCatalog;
    }

    // ==================== SELL / REFUND PRICING LOGIC ====================
    function rtGetItemSellInfo(item) {
        if (!item) return { nonRefundable: false, isUnique: true, basePrice: 0, sellPrice: null };
        const catalog = rtGetShopCatalog();
        const nName = rtNormName(item.name);

        // 1. Проверка, является ли предмет товаром из HoloNet (возврату НЕ подлежит!)
        if (item.nonRefundable === true || item.currency === 'referrals') {
            return { nonRefundable: true, isUnique: false, basePrice: 0, sellPrice: null };
        }
        const holoMatch = catalog.find(function(c) {
            return c.channel === 'holonet' && ((item.shopItemId && c.id === item.shopItemId) || (nName && rtNormName(c.name) === nName));
        });
        if (holoMatch) {
            return { nonRefundable: true, isUnique: false, basePrice: 0, sellPrice: null };
        }

        // 2. Поиск стандартной кредитной цены
        if (item.isUnique === true) {
            return { nonRefundable: false, isUnique: true, basePrice: 0, sellPrice: null };
        }
        let basePrice = Number(item.purchasePrice || 0) || 0;
        if (basePrice <= 0) {
            const creditMatch = catalog.find(function(c) {
                if (c.channel === 'holonet' || c.isService) return false;
                if (item.shopItemId && c.id === item.shopItemId) return true;
                if (nName && rtNormName(c.name) === nName) return true;
                // Также сопоставляем базовые книги без «ур 1 / ур 2» и чипы дроидов
                if (nName && c.sub === 'books' && nName.indexOf(rtNormName(c.name)) === 0) {
                    if (/ур\s*2/.test(nName) && c.sub2 === 'r30') return true;
                    if (/ур\s*3/.test(nName) && c.sub2 === 'r60') return true;
                    if (!/ур\s*[23]/.test(nName) && c.sub2 === 'r5') return true;
                }
                if (nName === 'вычислительный чип тип i' && c.id === 'dr_2') return true;
                if (nName === 'шлем мандалорской брони' && c.id === 'st_b3') return false;
                return false;
            });
            if (creditMatch && creditMatch.price > 0) basePrice = creditMatch.price;
        }

        if (basePrice <= 0) {
            return { nonRefundable: false, isUnique: true, basePrice: 0, sellPrice: null };
        }
        return {
            nonRefundable: false,
            isUnique: false,
            basePrice: basePrice,
            sellPrice: Math.floor(basePrice * RT_SELL_RATE)
        };
    }

    // ==================== API & DEMO BACKEND ====================
    function rtReadDemoDb() {
        try {
            const raw = localStorage.getItem(RT_DEMO_DB_STORAGE);
            if (raw) return JSON.parse(raw);
        } catch (e) {}
        return { codes: [], requests: [] };
    }
    function rtWriteDemoDb(db) {
        try { localStorage.setItem(RT_DEMO_DB_STORAGE, JSON.stringify(db)); } catch (e) {}
    }

    async function rtApiCall(payload) {
        if (rtIsDemoMode()) return rtDemoApi(payload);
        const url = rtGetScriptUrl();
        if (!url) {
            return {
                ok: false,
                error: rtIsAdmin()
                    ? 'URL веб-приложения не указан. Настрой его в Панели ГМ → ⚙️ Google Таблица или включи Демо-режим.'
                    : 'Личный Датапад временно на техобслуживании. Обратитесь к администратору.'
            };
        }
        try {
            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                redirect: 'follow',
                body: JSON.stringify(payload)
            });
            const text = await resp.text();
            try { return JSON.parse(text); }
            catch (parseErr) {
                return {
                    ok: false,
                    error: rtIsAdmin()
                        ? 'Некорректный ответ сервера. Проверь права доступа «Все» (Anyone) при развёртывании Apps Script.'
                        : 'Временная ошибка соединения с Личным Датападом. Попробуй чуть позже.'
                };
            }
        } catch (netErr) {
            return {
                ok: false,
                error: rtIsAdmin()
                    ? ('Ошибка сети: ' + (netErr.message || netErr))
                    : 'Не удалось связаться с Личным Датападом. Проверь интернет-соединение.'
            };
        }
    }

    function rtDemoApi(body) {
        const db = rtReadDemoDb();
        const act = body.action;
        const nowIso = new Date().toISOString();
        if (act === 'ping' || act === 'gm_ping') return { ok: true, message: 'Локальный демо-режим активен.' };
        if (act === 'auth_player' || act === 'get_player_requests') {
            const clean = String(body.code || '').trim().toUpperCase();
            const c = db.codes.find(function(x) { return x.code.toUpperCase() === clean && x.active === 'YES'; });
            if (!c) return { ok: false, error: 'Неверный код доступа.' };
            return { ok: true, dossierId: c.dossierId, playerName: c.playerName, requests: db.requests.filter(function(r) { return r.dossierId === c.dossierId; }) };
        }
        if (act === 'submit_request') {
            const clean = String(body.code || '').trim().toUpperCase();
            const c = db.codes.find(function(x) { return x.code.toUpperCase() === clean && x.active === 'YES'; });
            if (!c) return { ok: false, error: 'Неверный или отозванный код доступа' };
            const isGr75 = Boolean(body.isGr75 || (body.payload && body.payload.isGr75));
            const req = {
                id: 'DEMO-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
                createdAt: nowIso,
                dossierId: c.dossierId,
                playerName: body.playerName || c.playerName,
                type: body.type,
                status: 'pending',
                channelLabel: body.channelLabel || '',
                gr75Alert: isGr75 ? '⚠️ БОРТ GR-75 — ПРОВЕРИТЬ ДОСТУП' : '',
                isGr75: isGr75,
                summary: body.summary || '',
                currency: body.currency || 'credits',
                creditsDelta: Number(body.creditsDelta) || 0,
                referralsDelta: Number(body.referralsDelta) || 0,
                payload: body.payload || {},
                gmPriceOverrides: {},
                gmComment: '',
                resolvedAt: ''
            };
            db.requests.unshift(req);
            rtWriteDemoDb(db);
            return { ok: true, request: req };
        }
        if (act === 'gm_list_all') return { ok: true, codes: db.codes, requests: db.requests };
        if (act === 'gm_set_code') {
            const code = String(body.code || '').trim().toUpperCase();
            const ex = db.codes.find(function(x) { return x.dossierId === body.dossierId; });
            if (ex) { ex.code = code; ex.active = 'YES'; ex.updatedAt = nowIso; ex.playerName = body.playerName || ex.playerName; }
            else { db.codes.push({ dossierId: body.dossierId, playerName: body.playerName, code: code, active: 'YES', updatedAt: nowIso }); }
            rtWriteDemoDb(db);
            return { ok: true };
        }
        if (act === 'gm_revoke_code') {
            const ex = db.codes.find(function(x) { return x.dossierId === body.dossierId; });
            if (ex) { ex.active = 'REVOKED'; ex.updatedAt = nowIso; }
            rtWriteDemoDb(db);
            return { ok: true };
        }
        if (act === 'gm_resolve_request') {
            const req = db.requests.find(function(r) { return r.id === body.requestId; });
            if (!req) return { ok: false, error: 'Заявка не найдена' };
            req.status = body.status;
            if (body.finalCreditsDelta !== undefined && body.finalCreditsDelta !== null) req.creditsDelta = Number(body.finalCreditsDelta);
            if (body.finalReferralsDelta !== undefined && body.finalReferralsDelta !== null) req.referralsDelta = Number(body.finalReferralsDelta);
            req.gmPriceOverrides = body.gmPriceOverrides || {};
            req.gmComment = body.gmComment || '';
            req.resolvedAt = nowIso;
            rtWriteDemoDb(db);
            return { ok: true, request: req };
        }
        return { ok: false, error: 'Неизвестное действие' };
    }

    // ==================== DOSSIERS & UNIFIED EQUIPMENT POOL ====================
    function rtGetDossier(id) {
        rtEnsureCmsContainers();
        return (CMS_DATA.dossiers || []).find(function(d) { return d && d.id === id; }) || null;
    }

    function rtGetPlayerDossiers() {
        rtEnsureCmsContainers();
        return (CMS_DATA.dossiers || []).filter(function(d) { return d && d.kind === 'player'; });
    }

    function rtGetPlayerCompanions(playerDos) {
        if (!playerDos) return [];
        rtEnsureCmsContainers();
        const found = [];
        const seen = {};
        (playerDos.companions || []).forEach(function(ref) {
            if (!ref || !ref.routeId) return;
            const c = rtGetDossier(ref.routeId);
            if (c && c.kind === 'companion' && !seen[c.id]) { seen[c.id] = true; found.push(c); }
        });
        (CMS_DATA.dossiers || []).forEach(function(d) {
            if (d && d.kind === 'companion' && d.parentRoute === playerDos.id && !seen[d.id]) { seen[d.id] = true; found.push(d); }
        });
        return found;
    }

    function rtBuildEquipDraft(playerDos) {
        const comps = rtGetPlayerCompanions(playerDos);
        const itemsById = {};
        const assignments = {};
        const usedIds = {};

        const registerItems = function(ownerDos) {
            (ownerDos.items || []).forEach(function(raw, idx) {
                const clone = JSON.parse(JSON.stringify(raw));
                let iid = clone.id || (ownerDos.id + '_it_' + idx);
                while (usedIds[iid]) iid += '_x';
                usedIds[iid] = true;
                clone.id = iid;
                itemsById[iid] = clone;
                if (clone.equipped && RT_EQUIP_SLOTS.indexOf(clone.slot) !== -1) {
                    assignments[iid] = { ownerId: ownerDos.id, equipped: true, slot: clone.slot };
                } else {
                    assignments[iid] = { ownerId: playerDos.id, equipped: false, slot: clone.slot || 'other' };
                }
            });
        };
        registerItems(playerDos);
        comps.forEach(registerItems);

        return {
            playerId: playerDos.id,
            itemsById: itemsById,
            originalAssignments: JSON.parse(JSON.stringify(assignments)),
            assignments: assignments
        };
    }

    function rtEnsureEquipDraft(playerDos) {
        if (!playerDos) return null;
        if (!rtState.equipDraft || rtState.equipDraft.playerId !== playerDos.id) {
            rtState.equipDraft = rtBuildEquipDraft(playerDos);
        }
        const validIds = [playerDos.id].concat(rtGetPlayerCompanions(playerDos).map(function(c) { return c.id; }));
        if (!rtState.equipTargetId || validIds.indexOf(rtState.equipTargetId) === -1) rtState.equipTargetId = playerDos.id;
        return rtState.equipDraft;
    }

    function rtComputeEquipDiffs(playerDos, draft) {
        if (!draft) return [];
        const comps = rtGetPlayerCompanions(playerDos);
        const charMap = {};
        charMap[playerDos.id] = playerDos.name + ' (Герой)';
        comps.forEach(function(c) { charMap[c.id] = c.name + ' (Напарник)'; });

        const diffs = [];
        const targetIds = [playerDos.id].concat(comps.map(function(c) { return c.id; }));
        targetIds.forEach(function(tid) {
            RT_EQUIP_SLOTS.forEach(function(slot) {
                let oldId = null, newId = null;
                Object.keys(draft.itemsById).forEach(function(iid) {
                    const oa = draft.originalAssignments[iid];
                    const na = draft.assignments[iid];
                    if (oa && oa.equipped && oa.ownerId === tid && oa.slot === slot) oldId = iid;
                    if (na && na.equipped && na.ownerId === tid && na.slot === slot) newId = iid;
                });
                if (oldId !== newId) {
                    diffs.push({
                        targetId: tid,
                        targetName: charMap[tid] || tid,
                        slot: slot,
                        slotLabel: RT_SLOT_LABELS[slot] || slot,
                        oldItemName: oldId ? draft.itemsById[oldId].name : 'Пусто',
                        newItemName: newId ? draft.itemsById[newId].name : 'Пусто (в инвентарь игрока)'
                    });
                }
            });
        });
        return diffs;
    }

    function rtComputeCharCombatPreview(dos, equippedItems) {
        const baseHp = rtParseIntSafe(dos.combat && dos.combat.hp);
        const baseMelee = rtParseIntSafe(dos.combat && dos.combat.meleeDmg);
        const baseRanged = rtParseIntSafe(dos.combat && dos.combat.rangedDmg);
        const baseDef = rtParseIntSafe(dos.combat && dos.combat.defense);
        let addHp = 0, addMelee = 0, addRanged = 0, addDef = 0;
        const statAdd = {};
        equippedItems.forEach(function(it) {
            const cb = it.combatBonuses || {};
            addHp += Number(cb.hp) || 0;
            addMelee += Number(cb.meleeDmg) || 0;
            addRanged += Number(cb.rangedDmg) || 0;
            addDef += Number(cb.defense) || 0;
            (it.statBonuses || []).forEach(function(sb) {
                if (sb && sb.stat) statAdd[sb.stat] = (statAdd[sb.stat] || 0) + (Number(sb.val) || 0);
            });
        });
        return { hp: baseHp + addHp, meleeDmg: baseMelee + addMelee, rangedDmg: baseRanged + addRanged, defense: baseDef + addDef, statAdd: statAdd };
    }

    // ==================== APPLY APPROVED REQUEST TO CMS_DATA ====================
    function rtApplyApprovedRequestToCms(req, finalCreditsDelta, finalReferralsDelta) {
        const playerDos = rtGetDossier(req.dossierId);
        if (!playerDos) return { ok: false, error: 'Досье игрока ' + req.dossierId + ' не найдено.' };
        if (!Array.isArray(playerDos.items)) playerDos.items = [];
        if (!Array.isArray(playerDos.vehicles)) playerDos.vehicles = [];

        const curCredits = rtParseCredits(playerDos.credits);
        const curRefs = rtParseIntSafe(playerDos.referrals);

        if (req.type === 'purchase' || req.type === 'holonet' || req.type === 'service') {
            const itemsToAdd = (req.payload && Array.isArray(req.payload.items)) ? req.payload.items : [];
            itemsToAdd.forEach(function(entry, idx) {
                const tpl = entry.template || {};
                // Услуги мастерской не добавляются как предметы инвентаря — только списывают кредиты
                if (entry.isService || tpl.isService || tpl.slot === 'service') return;
                const qty = Math.max(1, parseInt(entry.qty, 10) || 1);
                for (let q = 0; q < qty; q++) {
                    if (tpl.slot === 'ship') {
                        playerDos.vehicles.push({
                            id: 'veh_buy_' + Date.now() + '_' + idx + '_' + q,
                            kind: 'ship',
                            routeId: '',
                            name: tpl.name || entry.name || 'Корабль',
                            category: tpl.cat || 'Космический корабль',
                            photo: '',
                            description: tpl.desc || '',
                            values: { crew: '', weapons: '', hp: '', shield: '', damage: '', speed: '', hyperdrive: '', requires: '' },
                            customFields: [],
                            modSlots: 0,
                            mods: []
                        });
                    } else {
                        playerDos.items.push({
                            id: 'it_buy_' + Date.now() + '_' + idx + '_' + q + '_' + Math.random().toString(36).slice(2, 5),
                            shopItemId: tpl.id || entry.shopItemId || '',
                            currency: req.type === 'holonet' ? 'referrals' : 'credits',
                            nonRefundable: req.type === 'holonet' || Boolean(tpl.nonRefundable),
                            purchasePrice: req.type === 'holonet' ? 0 : Number(entry.unitPrice || tpl.price || 0),
                            purchasePoints: req.type === 'holonet' ? Number(entry.unitPrice || tpl.price || 0) : 0,
                            equipped: false,
                            slot: RT_EQUIP_SLOTS.indexOf(tpl.slot) !== -1 ? tpl.slot : 'other',
                            name: tpl.name || entry.name || 'Предмет',
                            type: tpl.cat || 'Товар из Торгового терминала',
                            maker: '',
                            photo: '',
                            tc: 100,
                            damage: tpl.damage || '',
                            defense: tpl.defense || '',
                            bonusText: tpl.bonusText || '',
                            statBonuses: Array.isArray(tpl.statBonuses) ? JSON.parse(JSON.stringify(tpl.statBonuses)) : [],
                            combatBonuses: tpl.combatBonuses ? JSON.parse(JSON.stringify(tpl.combatBonuses)) : {},
                            grantedAbilities: Array.isArray(tpl.grantedAbilities) ? tpl.grantedAbilities.slice() : [],
                            modSlots: Number(tpl.modSlots) || 0,
                            mods: [],
                            specs: tpl.desc ? [['Описание', tpl.desc]] : []
                        });
                    }
                }
            });
            if (req.type === 'holonet') {
                playerDos.referrals = String(Math.max(0, curRefs + Number(finalReferralsDelta || 0)));
            } else {
                playerDos.credits = rtFormatCredits(Math.max(0, curCredits + Number(finalCreditsDelta || 0)));
            }
            return { ok: true };
        }

        if (req.type === 'sell') {
            const soldItems = (req.payload && Array.isArray(req.payload.items)) ? req.payload.items : [];
            const soldIdSet = {};
            const soldNames = [];
            soldItems.forEach(function(s) {
                if (s.itemId) soldIdSet[s.itemId] = true;
                else if (s.name) soldNames.push(s.name);
            });
            const removeFrom = function(arr) {
                return (arr || []).filter(function(it) {
                    if (it && it.id && soldIdSet[it.id]) { delete soldIdSet[it.id]; return false; }
                    const fi = soldNames.indexOf(it && it.name);
                    if (fi !== -1) { soldNames.splice(fi, 1); return false; }
                    return true;
                });
            };
            playerDos.items = removeFrom(playerDos.items);
            rtGetPlayerCompanions(playerDos).forEach(function(comp) { comp.items = removeFrom(comp.items); });
            playerDos.credits = rtFormatCredits(Math.max(0, curCredits + Number(finalCreditsDelta || 0)));
            return { ok: true };
        }

        if (req.type === 'equip') {
            const assignments = (req.payload && req.payload.assignments) ? req.payload.assignments : {};
            const comps = rtGetPlayerCompanions(playerDos);
            const allPool = {};
            const pullAll = function(dos) {
                (dos.items || []).forEach(function(it, idx) {
                    const key = it.id || (dos.id + '_it_' + idx);
                    it.id = key;
                    allPool[key] = it;
                });
            };
            pullAll(playerDos);
            comps.forEach(pullAll);

            const nextPlayerItems = [];
            const nextCompItems = {};
            comps.forEach(function(c) { nextCompItems[c.id] = []; });

            Object.keys(allPool).forEach(function(iid) {
                const it = allPool[iid];
                const asg = assignments[iid];
                if (asg && asg.equipped && RT_EQUIP_SLOTS.indexOf(asg.slot) !== -1) {
                    it.equipped = true;
                    it.slot = asg.slot;
                    if (asg.ownerId === playerDos.id) nextPlayerItems.push(it);
                    else if (nextCompItems[asg.ownerId]) nextCompItems[asg.ownerId].push(it);
                    else { it.equipped = false; nextPlayerItems.push(it); }
                } else {
                    it.equipped = false;
                    nextPlayerItems.push(it);
                }
            });

            playerDos.items = nextPlayerItems;
            comps.forEach(function(c) { c.items = nextCompItems[c.id]; });
            return { ok: true };
        }

        if (req.type === 'quest') {
            return { ok: true, noCmsChange: true };
        }

        return { ok: false, error: 'Неизвестный тип заявки' };
    }

    // ==================== RENDER ENGINE ====================
    function rtRender() {
        const root = document.getElementById('rtModalRoot');
        if (!root) return;
        if (!rtState.open) {
            root.classList.remove('open');
            return;
        }
        root.classList.add('open');
        rtEnsureCmsContainers();

        const isAdmin = rtIsAdmin();
        if (rtState.viewMode === 'gm' && !isAdmin) rtState.viewMode = 'player';

        const pendingGmCount = rtState.gmRequests.filter(function(r) { return r.status === 'pending'; }).length;
        const pendingGr75Count = rtState.gmRequests.filter(function(r) { return r.status === 'pending' && r.isGr75; }).length;

        // Для обычных игроков НИКАКИХ упоминаний Google Таблицы или демо-режима!
        let headerButtons = '';
        if (isAdmin) {
            const demo = rtIsDemoMode();
            const urlSet = Boolean(rtGetScriptUrl());
            headerButtons += demo
                ? '<span class="rt-pill warn">🧪 Демо-режим</span>'
                : (urlSet ? '<span class="rt-pill ok">🟢 Сервер подключён</span>' : '<span class="rt-pill err">⚠️ Не настроен</span>');
            if (pendingGr75Count > 0) {
                headerButtons += '<span class="rt-pill purple">🛸 GR-75: ' + pendingGr75Count + '</span>';
            }
            headerButtons +=
                '<button type="button" class="rt-btn sm ' + (rtState.viewMode === 'player' ? 'primary' : '') + '" data-rt-action="switch-view" data-val="player">👤 Вид игрока</button>' +
                '<button type="button" class="rt-btn sm ' + (rtState.viewMode === 'gm' ? 'amber' : '') + '" data-rt-action="switch-view" data-val="gm">🛡️ Панель ГМ' + (pendingGmCount ? ' (' + pendingGmCount + ')' : '') + '</button>';
        }
        headerButtons += '<button type="button" class="rt-btn sm" data-rt-action="close">✕ Вернуться в Архив</button>';

        let bodyHtml = '';
        if (rtState.viewMode === 'gm') {
            bodyHtml = rtRenderGmHub();
        } else if (!rtState.playerDossierId) {
            bodyHtml = rtRenderLoginScreen();
        } else {
            bodyHtml = rtRenderPlayerHub();
        }

        root.innerHTML =
            '<div class="rt-shell">' +
                '<div class="rt-topbar">' +
                    '<div class="rt-brand">' +
                        '<div class="rt-brand-mark">◈</div>' +
                        '<div>' +
                            '<div class="rt-brand-title">Личный Датапад</div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="rt-top-actions">' + headerButtons + '</div>' +
                '</div>' +
                bodyHtml +
            '</div>';

        rtBindEvents(root);
        rtUpdateBadges();
        if (typeof replaceCreditSymbolsIn === 'function') replaceCreditSymbolsIn(root);
    }

    function rtRenderLoginScreen() {
        return (
            '<div class="rt-login-wrap">' +
                '<div class="rt-login-card">' +
                    '<div style="font-size:34px; margin-bottom:6px;">🔐</div>' +
                    '<h2 style="margin:0 0 6px; font-size:20px; color:#fff;">Доступ к Личному Датападу</h2>' +
                    '<p style="margin:0 0 18px; font-size:13px; color:#94a3b8; line-height:1.5;">Введи личный код доступа своего персонажа, выданный администратором. Код привязан к твоему досье и скрыт от остальных игроков.</p>' +
                    '<form id="rtLoginForm" style="display:flex; flex-direction:column; gap:10px;">' +
                        '<input type="text" id="rtCodeInput" class="rt-input" style="text-align:center; font-size:16px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase;" placeholder="DT-XXXX-XXXX" value="' + rtEsc(rtState.authCode) + '" autocomplete="off" required>' +
                        '<button type="submit" class="rt-btn primary" style="padding:11px;" ' + (rtState.loading ? 'disabled' : '') + '>' + (rtState.loading ? '⏳ Проверка кода...' : '🔓 Открыть Датапад') + '</button>' +
                    '</form>' +
                '</div>' +
            '</div>'
        );
    }

    function rtRenderPlayerHub() {
        const playerDos = rtGetDossier(rtState.playerDossierId);
        if (!playerDos) {
            return '<div class="rt-login-wrap"><div class="rt-login-card"><p>Досье не найдено.</p><button class="rt-btn" data-rt-action="logout">Выйти</button></div></div>';
        }
        const credits = rtParseCredits(playerDos.credits);
        const referrals = rtParseIntSafe(playerDos.referrals);
        const rating = rtParseIntSafe(playerDos.rating);
        const comps = rtGetPlayerCompanions(playerDos);
        const cartCount = Object.values(rtState.cart).reduce(function(a, b) { return a + (Number(b) || 0); }, 0);
        const holoCartCount = Object.values(rtState.holoCart).reduce(function(a, b) { return a + (Number(b) || 0); }, 0);
        const sellCount = Object.keys(rtState.sellSelectedIds).length;
        const draft = rtEnsureEquipDraft(playerDos);
        const equipDiffCount = rtComputeEquipDiffs(playerDos, draft).length;
        const pendingMyReqs = rtState.playerRequests.filter(function(r) { return r.status === 'pending'; }).length;

        const compPills = comps.length
            ? '<div style="margin-top:9px; display:flex; flex-wrap:wrap; gap:5px;">' +
                  comps.map(function(c) { return '<span class="rt-pill cyan">🤝 ' + rtEsc(c.name) + '</span>'; }).join('') +
              '</div>'
            : '';

        const railHtml =
            '<aside class="rt-rail">' +
                '<div class="rt-hero-card">' +
                    '<div class="rt-hero-name">' + rtEsc(playerDos.name) + '</div>' +
                    '<div class="rt-hero-meta">' + rtEsc(playerDos.factionName && playerDos.factionName !== 'Нет' ? playerDos.factionName : 'Нейтральные силы') + (playerDos.rankName ? ' · ' + rtEsc(playerDos.rankName) : '') + '</div>' +
                    '<div class="rt-kpi-grid cols-3">' +
                        '<div class="rt-kpi"><div class="rt-kpi-label">Кредиты</div><div class="rt-kpi-val gold">' + rtFormatCredits(credits) + ' ₭</div></div>' +
                        '<div class="rt-kpi"><div class="rt-kpi-label">Очки реф.</div><div class="rt-kpi-val amber">✦ ' + referrals + '</div></div>' +
                        '<div class="rt-kpi"><div class="rt-kpi-label">Рейтинг</div><div class="rt-kpi-val green">⭐ ' + rating + '</div></div>' +
                    '</div>' +
                    compPills +
                '</div>' +
                '<nav class="rt-nav">' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.playerTab === 'shop' ? 'active' : '') + '" data-rt-action="player-tab" data-val="shop"><span>🛒 Магазин (₭)</span>' + (cartCount ? '<span class="rt-count">' + cartCount + '</span>' : '') + '</button>' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.playerTab === 'holonet' ? 'holo-active' : '') + '" data-rt-action="player-tab" data-val="holonet"><span>✨ HoloNet (✦ Очки)</span>' + (holoCartCount ? '<span class="rt-count gold">' + holoCartCount + '</span>' : '') + '</button>' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.playerTab === 'equip' ? 'active' : '') + '" data-rt-action="player-tab" data-val="equip"><span>🛡️ Экипировка</span>' + (equipDiffCount ? '<span class="rt-count gold">' + equipDiffCount + '</span>' : '') + '</button>' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.playerTab === 'sell' ? 'active' : '') + '" data-rt-action="player-tab" data-val="sell"><span>💰 Продажа (35%)</span>' + (sellCount ? '<span class="rt-count gold">' + sellCount + '</span>' : '') + '</button>' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.playerTab === 'history' ? 'active' : '') + '" data-rt-action="player-tab" data-val="history"><span>📜 Мои заявки</span>' + (pendingMyReqs ? '<span class="rt-count">' + pendingMyReqs + '</span>' : '') + '</button>' +
                    '<button type="button" class="rt-nav-btn" data-rt-action="open-quest-form" style="border-color:rgba(56,189,248,0.35);"><span>🎯 Заявка на квест</span><span class="rt-count">↗</span></button>' +
                '</nav>' +
                '<div style="margin-top:auto; display:flex; flex-direction:column; gap:7px;">' +
                    '<button type="button" class="rt-btn sm" data-rt-action="refresh-player">🔄 Обновить статусы</button>' +
                    '<button type="button" class="rt-btn sm" data-rt-action="logout">🚪 Выйти</button>' +
                '</div>' +
            '</aside>';

        let mainHtml = '';
        if (rtState.playerTab === 'shop') mainHtml = rtRenderCreditShopTab(playerDos, credits, rating);
        else if (rtState.playerTab === 'holonet') mainHtml = rtRenderHoloNetTab(playerDos, referrals);
        else if (rtState.playerTab === 'equip') mainHtml = rtRenderEquipTab(playerDos, comps);
        else if (rtState.playerTab === 'sell') mainHtml = rtRenderSellTab(playerDos, comps);
        else mainHtml = rtRenderHistoryTab();

        return '<div class="rt-hub">' + railHtml + '<section class="rt-main">' + mainHtml + '</section></div>';
    }

    function rtRenderCreditShopTab(playerDos, credits, rating) {
        const catalog = rtGetShopCatalog();
        const chId = rtState.shopChannel;
        const chAccess = rtGetChannelAccess(chId, playerDos);
        const subFilters = (typeof getSubFiltersForChannel === 'function') ? getSubFiltersForChannel(chId) : [{ id: 'all', label: 'Все' }];
        if (subFilters.length && !subFilters.some(function(sf) { return sf.id === rtState.shopSub; })) {
            if (chId === 'factions' && rtGetPlayerFactionGroup(playerDos) === 'rebellion' && subFilters.some(function(sf) { return sf.id === 'reb_30'; })) {
                rtState.shopSub = 'reb_30';
            } else {
                rtState.shopSub = subFilters[0].id;
            }
        }
        const q = rtState.shopSearch.trim().toLowerCase();

        const chPills = RT_CREDIT_CHANNELS.map(function(c) {
            const acc = rtGetChannelAccess(c.id, playerDos);
            const activeCls = chId === c.id ? (c.id === 'gr75' || c.id === 'shadow' ? 'active-purple' : 'active') : '';
            return '<button type="button" class="rt-chip ' + activeCls + (!acc.allowed ? ' locked-ch' : '') + '" data-rt-action="shop-ch" data-val="' + c.id + '">' +
                (!acc.allowed ? '🔒 ' : '') + c.label +
            '</button>';
        }).join('');

        let chBanner = '';
        if (!chAccess.allowed) {
            chBanner = '<div class="rt-banner err">🔒 <strong>Доступ ограничен по фракции:</strong> ' + rtEsc(chAccess.reason) + '</div>';
        } else if (chId === 'gr75') {
            chBanner = '<div class="rt-banner purple">🛸 <strong>Борт GR-75 (доступен всем фракциям):</strong> покупки возможны, когда твой персонаж находится на планете текущей стоянки судна. При отправке заявки администратору придёт специальное уведомление, и он подтвердит или отклонит доступ.</div>';
        } else if (chId === 'workshop') {
            chBanner = '<div class="rt-banner amber">🔧 <strong>Инженерный цех:</strong> здесь можно купить детали/модули и заказать гарантированные услуги мастерской (демонтаж, сборка, модификация, ремонт по ТС). Для услуг обязательно укажи в комментарии название предмета!</div>';
        }

        const filtered = catalog.filter(function(item) {
            if (item.channel !== chId) return false;
            if (rtState.shopSub !== 'all' && item.sub !== rtState.shopSub) return false;
            if (rtState.shopOnlyRatingOk && item.minRating > rating) return false;
            if (q) {
                const hay = (item.name + ' ' + item.cat + ' ' + item.desc + ' ' + item.stats).toLowerCase();
                if (hay.indexOf(q) === -1) return false;
            }
            return true;
        });

        let cardsHtml = '';
        if (!filtered.length) {
            cardsHtml = '<div class="rt-panel" style="text-align:center; color:#94a3b8; padding:26px;">По выбранным фильтрам товары не найдены.</div>';
        } else {
            cardsHtml = '<div class="rt-grid-2">' + filtered.map(function(item) {
                const facAcc = rtGetItemFactionAccess(item, playerDos);
                const ratingLocked = item.minRating > 0 && rating < item.minRating;
                const locked = !facAcc.allowed || ratingLocked;
                const inCartQty = Number(rtState.cart[item.id]) || 0;

                const badges = [];
                if (!facAcc.allowed) badges.push('<span class="rt-pill err">🔒 ' + rtEsc(facAcc.reason) + '</span>');
                if (item.isGr75) badges.push('<span class="rt-pill purple">🛸 Борт GR-75</span>');
                if (item.isService) badges.push('<span class="rt-pill warn">🔧 Услуга цеха</span>');
                if (item.minRating > 0) {
                    badges.push(ratingLocked
                        ? '<span class="rt-pill err">🔒 Рейтинг ' + item.minRating + '+ (у вас: ' + rating + ')</span>'
                        : '<span class="rt-pill ok">⭐ Рейтинг ' + item.minRating + '+</span>');
                }

                return (
                    '<div class="rt-item-card ' + (locked ? 'locked' : '') + (inCartQty ? ' selected' : '') + '">' +
                        '<div>' +
                            '<div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">' +
                                '<div style="font-weight:800; font-size:13.5px; color:#fff;">' + rtEsc(item.name) + '</div>' +
                                '<span class="rt-pill cyan" style="flex-shrink:0;">' + rtEsc(RT_SLOT_LABELS[item.slot] || 'Товар') + '</span>' +
                            '</div>' +
                            '<div style="font-size:11px; color:#94a3b8; margin-top:2px;">' + rtEsc(item.cat) + '</div>' +
                            (badges.length ? '<div style="margin-top:7px; display:flex; flex-wrap:wrap; gap:5px;">' + badges.join('') + '</div>' : '') +
                            (item.stats ? '<div style="margin-top:6px; font-size:11.5px; color:#bae6fd; line-height:1.4;">' + rtEsc(item.stats) + '</div>' : '') +
                            (item.desc ? '<div style="margin-top:4px; font-size:11.5px; color:#94a3b8; line-height:1.4;">' + rtEsc(item.desc) + '</div>' : '') +
                        '</div>' +
                        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:8px; border-top:1px solid rgba(51,65,85,0.5);">' +
                            '<div style="font-size:15px; font-weight:800; color:#fde047;">' + rtFormatCredits(item.price) + ' ₭</div>' +
                            (locked
                                ? '<button type="button" class="rt-btn sm" disabled>🔒 Недоступно</button>'
                                : (inCartQty
                                    ? '<div style="display:flex; align-items:center; gap:5px;">' +
                                          '<button type="button" class="rt-btn sm" data-rt-action="cart-dec" data-id="' + rtEsc(item.id) + '">−</button>' +
                                          '<span style="font-weight:800; min-width:22px; text-align:center;">' + inCartQty + '</span>' +
                                          '<button type="button" class="rt-btn sm primary" data-rt-action="cart-inc" data-id="' + rtEsc(item.id) + '">+</button>' +
                                      '</div>'
                                    : '<button type="button" class="rt-btn sm ' + (item.isGr75 ? 'purple' : 'primary') + '" data-rt-action="cart-inc" data-id="' + rtEsc(item.id) + '">+ В корзину</button>')) +
                        '</div>' +
                    '</div>'
                );
            }).join('') + '</div>';
        }

        // Корзина за кредиты
        const cartEntries = Object.keys(rtState.cart).map(function(id) {
            const it = catalog.find(function(c) { return c.id === id; });
            return it ? { item: it, qty: Number(rtState.cart[id]) || 0 } : null;
        }).filter(function(x) { return x && x.qty > 0; });

        const totalCost = cartEntries.reduce(function(sum, e) { return sum + (Number(e.item.price) || 0) * e.qty; }, 0);
        const leftAfter = credits - totalCost;
        const canAfford = leftAfter >= 0;
        const hasGr75 = cartEntries.some(function(e) { return e.item.isGr75; });
        const hasService = cartEntries.some(function(e) { return e.item.isService; });

        const stickyCart = cartEntries.length
            ? '<div class="rt-sticky-bar">' +
                  '<div style="flex:1; min-width:220px;">' +
                      '<div style="font-size:12.5px; color:#fff; font-weight:700;">Корзина (' + cartEntries.reduce(function(a, b) { return a + b.qty; }, 0) + ' шт.): ' +
                          '<span style="color:#fde047;">' + rtFormatCredits(totalCost) + ' ₭</span> · Остаток: ' +
                          '<span style="color:' + (canAfford ? '#6ee7b7' : '#f87171') + ';">' + rtFormatCredits(leftAfter) + ' ₭</span>' +
                          (hasGr75 ? ' <span class="rt-pill purple">🛸 Есть товары GR-75</span>' : '') +
                      '</div>' +
                      '<div style="font-size:11.5px; color:#94a3b8; margin-top:2px;">' +
                          cartEntries.map(function(e) { return rtEsc(e.item.name) + ' ×' + e.qty; }).join(', ') +
                      '</div>' +
                  '</div>' +
                  '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                      '<input type="text" id="rtShopCommentInput" class="rt-input" style="width:230px;" placeholder="' + (hasService ? 'Укажи предмет для услуги цеха!' : 'Комментарий ГМ (планета / выбор корабля)') + '" value="' + rtEsc(rtState.shopComment) + '">' +
                      '<button type="button" class="rt-btn sm" data-rt-action="cart-clear">Очистить</button>' +
                      '<button type="button" class="rt-btn success" data-rt-action="submit-purchase" ' + ((!canAfford || rtState.loading) ? 'disabled' : '') + '>' +
                          (canAfford ? '📤 Отправить заявку' : '❌ Не хватает кредитов') +
                      '</button>' +
                  '</div>' +
              '</div>'
            : '';

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div>' +
                        '<h3 class="rt-section-title">🛒 Торговый каталог (за Кредиты ₭)</h3>' +
                        '<p class="rt-section-desc">Цены, рейтинги и доступность по фракциям синхронизированы с Торговым терминалом Архива.</p>' +
                    '</div>' +
                '</div>' +
                '<div class="rt-filters">' + chPills + '</div>' +
                chBanner +
                '<div class="rt-filters">' +
                    '<input type="text" id="rtShopSearchInput" class="rt-input" style="min-width:210px; flex:1;" placeholder="Поиск по названию, бонусу, характеристикам..." value="' + rtEsc(rtState.shopSearch) + '">' +
                    '<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:#cbd5e1; cursor:pointer;">' +
                        '<input type="checkbox" id="rtShopOnlyRatingCb" ' + (rtState.shopOnlyRatingOk ? 'checked' : '') + '> Только по моему рейтингу (⭐ ' + rating + ')' +
                    '</label>' +
                '</div>' +
                '<div class="rt-filters">' +
                    subFilters.map(function(sf) {
                        return '<button type="button" class="rt-chip ' + (rtState.shopSub === sf.id ? 'active' : '') + '" data-rt-action="shop-sub" data-val="' + sf.id + '">' + rtEsc(sf.label) + '</button>';
                    }).join('') +
                '</div>' +
                cardsHtml +
            '</div>' +
            stickyCart
        );
    }

    function rtRenderHoloNetTab(playerDos, referrals) {
        const catalog = rtGetShopCatalog().filter(function(c) { return c.channel === 'holonet'; });
        const q = rtState.holoSearch.trim().toLowerCase();
        const subFilters = [
            { id: 'gear', label: '🛡️ Броня, Оружие и Артефакты' },
            { id: 'companions', label: '🤖 Спутники (40 ✦)' },
            { id: 'ships', label: '🚀 Корабли (90–150 ✦)' }
        ];
        if (!subFilters.some(function(sf) { return sf.id === rtState.holoSub; })) {
            rtState.holoSub = subFilters[0].id;
        }

        const filtered = catalog.filter(function(item) {
            if (rtState.holoSub !== 'all' && item.sub !== rtState.holoSub) return false;
            if (q && (item.name + ' ' + item.desc + ' ' + item.stats).toLowerCase().indexOf(q) === -1) return false;
            return true;
        });

        const cardsHtml = !filtered.length
            ? '<div class="rt-panel" style="text-align:center; color:#94a3b8; padding:26px;">Товары не найдены.</div>'
            : '<div class="rt-grid-2">' + filtered.map(function(item) {
                const qty = Number(rtState.holoCart[item.id]) || 0;
                return (
                    '<div class="rt-item-card ' + (qty ? 'selected' : '') + '" style="border-color:rgba(251,191,36,0.42);">' +
                        '<div>' +
                            '<div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">' +
                                '<div style="font-weight:800; font-size:13.5px; color:#fef3c7;">' + rtEsc(item.name) + '</div>' +
                                '<span class="rt-pill warn" style="flex-shrink:0;">' + rtEsc(RT_SLOT_LABELS[item.slot] || 'HoloNet') + '</span>' +
                            '</div>' +
                            '<div style="margin-top:6px;"><span class="rt-pill err">🚫 Возврату не подлежит</span></div>' +
                            (item.stats ? '<div style="margin-top:6px; font-size:11.5px; color:#fde68a; line-height:1.4;">' + rtEsc(item.stats) + '</div>' : '') +
                            (item.desc ? '<div style="margin-top:4px; font-size:11.5px; color:#cbd5e1; line-height:1.4;">' + rtEsc(item.desc) + '</div>' : '') +
                        '</div>' +
                        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:8px; border-top:1px solid rgba(251,191,36,0.25);">' +
                            '<div style="font-size:15px; font-weight:800; color:#fbbf24;">✦ ' + item.price + ' очков</div>' +
                            (qty
                                ? '<div style="display:flex; align-items:center; gap:5px;">' +
                                      '<button type="button" class="rt-btn sm" data-rt-action="holo-dec" data-id="' + rtEsc(item.id) + '">−</button>' +
                                      '<span style="font-weight:800; min-width:22px; text-align:center;">' + qty + '</span>' +
                                      '<button type="button" class="rt-btn sm amber" data-rt-action="holo-inc" data-id="' + rtEsc(item.id) + '">+</button>' +
                                  '</div>'
                                : '<button type="button" class="rt-btn sm amber" data-rt-action="holo-inc" data-id="' + rtEsc(item.id) + '">+ Выбрать</button>') +
                        '</div>' +
                    '</div>'
                );
            }).join('') + '</div>';

        const cartEntries = Object.keys(rtState.holoCart).map(function(id) {
            const it = catalog.find(function(c) { return c.id === id; });
            return it ? { item: it, qty: Number(rtState.holoCart[id]) || 0 } : null;
        }).filter(function(x) { return x && x.qty > 0; });

        const totalPts = cartEntries.reduce(function(sum, e) { return sum + (Number(e.item.price) || 0) * e.qty; }, 0);
        const leftPts = referrals - totalPts;
        const canAfford = leftPts >= 0;

        const stickyHolo = cartEntries.length
            ? '<div class="rt-sticky-bar" style="border-top-color:rgba(251,191,36,0.5);">' +
                  '<div style="flex:1; min-width:220px;">' +
                      '<div style="font-size:12.5px; color:#fff; font-weight:700;">Выбрано в HoloNet: ' +
                          '<span style="color:#fbbf24;">✦ ' + totalPts + ' очков</span> · Остаток: ' +
                          '<span style="color:' + (canAfford ? '#6ee7b7' : '#f87171') + ';">✦ ' + leftPts + ' очков</span>' +
                      '</div>' +
                      '<div style="font-size:11.5px; color:#cbd5e1; margin-top:2px;">' +
                          cartEntries.map(function(e) { return rtEsc(e.item.name) + ' ×' + e.qty; }).join(', ') +
                      '</div>' +
                  '</div>' +
                  '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                      '<input type="text" id="rtHoloCommentInput" class="rt-input" style="width:210px;" placeholder="Комментарий ГМ (опц.)" value="' + rtEsc(rtState.holoComment) + '">' +
                      '<button type="button" class="rt-btn sm" data-rt-action="holo-clear">Очистить</button>' +
                      '<button type="button" class="rt-btn amber" data-rt-action="submit-holonet" ' + ((!canAfford || rtState.loading) ? 'disabled' : '') + '>' +
                          (canAfford ? '📤 Отправить заявку (HoloNet)' : '❌ Не хватает очков реф.') +
                      '</button>' +
                  '</div>' +
              '</div>'
            : '';

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div>' +
                        '<h3 class="rt-section-title" style="color:#fde68a;">✨ HOLONET // Премиум-узел (Очки рефералов)</h3>' +
                        '<p class="rt-section-desc">Отдельный магазин эксклюзивного снаряжения, спутников и кораблей. Твой баланс: <strong style="color:#fbbf24;">✦ ' + referrals + ' очков рефералов</strong>.</p>' +
                    '</div>' +
                '</div>' +
                '<div class="rt-banner amber">⚠️ <strong>Важно:</strong> товары HoloNet оплачиваются исключительно <strong>очками рефералов (✦)</strong> и <strong>обмену / обратной продаже не подлежат</strong>.</div>' +
                '<div class="rt-filters">' +
                    '<input type="text" id="rtHoloSearchInput" class="rt-input" style="min-width:210px; flex:1;" placeholder="Поиск в HoloNet..." value="' + rtEsc(rtState.holoSearch) + '">' +
                '</div>' +
                '<div class="rt-filters">' +
                    subFilters.map(function(sf) {
                        return '<button type="button" class="rt-chip ' + (rtState.holoSub === sf.id ? 'active-amber' : '') + '" data-rt-action="holo-sub" data-val="' + sf.id + '">' + rtEsc(sf.label) + '</button>';
                    }).join('') +
                '</div>' +
                cardsHtml +
            '</div>' +
            stickyHolo
        );
    }

    function rtRenderEquipTab(playerDos, comps) {
        const draft = rtEnsureEquipDraft(playerDos);
        const targets = [playerDos].concat(comps);
        const activeTarget = targets.find(function(t) { return t.id === rtState.equipTargetId; }) || playerDos;
        const isCompTarget = activeTarget.id !== playerDos.id;

        const targetBtns = targets.map(function(t) {
            const isHero = t.id === playerDos.id;
            return '<button type="button" class="rt-target-btn ' + (t.id === activeTarget.id ? 'active' : '') + '" data-rt-action="equip-target" data-id="' + rtEsc(t.id) + '">' +
                (isHero ? '👤 ' : '🤝 ') + rtEsc(t.name) + (isHero ? ' (Герой)' : ' (Напарник)') +
            '</button>';
        }).join('');

        const equippedNow = [];
        const slotsHtml = RT_EQUIP_SLOTS.map(function(slot) {
            let curItem = null, origItemId = null;
            Object.keys(draft.itemsById).forEach(function(iid) {
                const a = draft.assignments[iid];
                const oa = draft.originalAssignments[iid];
                if (a && a.equipped && a.ownerId === activeTarget.id && a.slot === slot) curItem = draft.itemsById[iid];
                if (oa && oa.equipped && oa.ownerId === activeTarget.id && oa.slot === slot) origItemId = iid;
            });
            if (curItem) equippedNow.push(curItem);
            const changed = (curItem ? curItem.id : null) !== origItemId;
            return (
                '<div class="rt-slot-row ' + (changed ? 'changed' : '') + '">' +
                    '<div style="min-width:0; flex:1;">' +
                        '<div style="font-size:10.5px; color:#7dd3fc; font-weight:800; text-transform:uppercase; letter-spacing:0.06em;">' + rtEsc(RT_SLOT_LABELS[slot]) + (changed ? ' · <span style="color:#6ee7b7;">изменено</span>' : '') + '</div>' +
                        (curItem
                            ? '<div style="font-size:13.5px; font-weight:700; color:#fff; margin-top:2px;">' + rtEsc(curItem.name) + '</div>' +
                              (curItem.bonusText ? '<div style="font-size:11.5px; color:#94a3b8; margin-top:2px;">' + rtEsc(curItem.bonusText) + '</div>' : '')
                            : '<div style="font-size:12.5px; color:#64748b; margin-top:2px;">— Пустой слот —</div>') +
                    '</div>' +
                    (curItem ? '<button type="button" class="rt-btn sm" data-rt-action="equip-unequip" data-id="' + rtEsc(curItem.id) + '">Снять в инвентарь</button>' : '') +
                '</div>'
            );
        }).join('');

        const origEquipped = [];
        Object.keys(draft.itemsById).forEach(function(iid) {
            const oa = draft.originalAssignments[iid];
            if (oa && oa.equipped && oa.ownerId === activeTarget.id) origEquipped.push(draft.itemsById[iid]);
        });
        const oldPrev = rtComputeCharCombatPreview(activeTarget, origEquipped);
        const newPrev = rtComputeCharCombatPreview(activeTarget, equippedNow);

        const fmtDelta = function(label, o, n) {
            const diff = n - o;
            const dStr = diff === 0 ? '' : ' <span style="color:' + (diff > 0 ? '#6ee7b7' : '#f87171') + ';">(' + (diff > 0 ? '+' : '') + diff + ')</span>';
            return '<div class="rt-kpi"><div class="rt-kpi-label">' + label + '</div><div class="rt-kpi-val" style="font-size:12.5px;">' + n + dStr + '</div></div>';
        };
        const allStatKeys = {};
        Object.keys(oldPrev.statAdd).forEach(function(k) { allStatKeys[k] = true; });
        Object.keys(newPrev.statAdd).forEach(function(k) { allStatKeys[k] = true; });
        const statBadges = Object.keys(allStatKeys).map(function(k) {
            const o = oldPrev.statAdd[k] || 0, n = newPrev.statAdd[k] || 0;
            if (o === 0 && n === 0) return '';
            const diff = n - o;
            const cls = diff > 0 ? 'ok' : (diff < 0 ? 'err' : 'cyan');
            return '<span class="rt-pill ' + cls + '">' + rtEsc(RT_STAT_LABELS[k] || k) + ': +' + n + (diff !== 0 ? ' (' + (diff > 0 ? '+' : '') + diff + ')' : '') + '</span>';
        }).filter(Boolean).join(' ');

        const freeItems = Object.keys(draft.itemsById).map(function(iid) {
            const a = draft.assignments[iid];
            return (a && !a.equipped) ? draft.itemsById[iid] : null;
        }).filter(Boolean).filter(function(it) {
            return rtState.equipSlotFilter === 'all' || (it.slot || 'other') === rtState.equipSlotFilter;
        });

        const freeHtml = !freeItems.length
            ? '<div style="text-align:center; color:#64748b; padding:22px; font-size:12.5px;">Нет свободных предметов в этой категории.</div>'
            : freeItems.map(function(it) {
                const isNative = RT_EQUIP_SLOTS.indexOf(it.slot) !== -1;
                const actionBtn = isNative
                    ? '<button type="button" class="rt-btn sm primary" data-rt-action="equip-put" data-id="' + rtEsc(it.id) + '" data-slot="' + rtEsc(it.slot) + '">Надеть (' + rtEsc(RT_SLOT_LABELS[it.slot]) + ')</button>'
                    : '<div style="display:flex; gap:5px; align-items:center;">' +
                          '<select class="rt-select" data-rt-slot-pick="' + rtEsc(it.id) + '" style="padding:4px 6px; font-size:11.5px;">' +
                              RT_EQUIP_SLOTS.map(function(s) { return '<option value="' + s + '">' + RT_SLOT_LABELS[s] + '</option>'; }).join('') +
                          '</select>' +
                          '<button type="button" class="rt-btn sm primary" data-rt-action="equip-put-custom" data-id="' + rtEsc(it.id) + '">Надеть</button>' +
                      '</div>';
                return (
                    '<div class="rt-slot-row">' +
                        '<div style="min-width:0; flex:1;">' +
                            '<div style="font-size:13px; font-weight:700; color:#fff;">' + rtEsc(it.name) + '</div>' +
                            '<div style="font-size:11px; color:#94a3b8; margin-top:2px;">' + rtEsc(RT_SLOT_LABELS[it.slot || 'other'] || 'Прочее') + (it.bonusText ? ' · ' + rtEsc(it.bonusText) : '') + '</div>' +
                        '</div>' +
                        actionBtn +
                    '</div>'
                );
            }).join('');

        const diffs = rtComputeEquipDiffs(playerDos, draft);
        const stickyEquip = diffs.length
            ? '<div class="rt-sticky-bar">' +
                  '<div style="flex:1; min-width:220px;">' +
                      '<div style="font-size:12.5px; color:#6ee7b7; font-weight:800;">Изменений экипировки: ' + diffs.length + '</div>' +
                      '<div style="font-size:11.5px; color:#cbd5e1; margin-top:2px;">' +
                          diffs.slice(0, 3).map(function(d) { return rtEsc(d.targetName) + ' [' + rtEsc(d.slotLabel) + ']: ' + rtEsc(d.newItemName); }).join(' · ') +
                          (diffs.length > 3 ? ' ... (+' + (diffs.length - 3) + ')' : '') +
                      '</div>' +
                  '</div>' +
                  '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                      '<input type="text" id="rtEquipCommentInput" class="rt-input" style="width:200px;" placeholder="Комментарий ГМ (опц.)" value="' + rtEsc(rtState.equipComment) + '">' +
                      '<button type="button" class="rt-btn sm" data-rt-action="equip-reset">↺ Сбросить</button>' +
                      '<button type="button" class="rt-btn success" data-rt-action="submit-equip" ' + (rtState.loading ? 'disabled' : '') + '>📤 Отправить заявку</button>' +
                  '</div>' +
              '</div>'
            : '';

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div>' +
                        '<h3 class="rt-section-title">🛡️ Управление экипировкой (Герой и Напарники)</h3>' +
                        '<p class="rt-section-desc">Общий инвентарь хранится строго у игрока. Все предметы, снятые с напарников, автоматически возвращаются в твой инвентарь.</p>' +
                    '</div>' +
                '</div>' +
                '<div class="rt-target-tabs">' + targetBtns + '</div>' +
                '<div class="rt-equip-split">' +
                    '<div class="rt-panel">' +
                        '<div class="rt-panel-title">' + (isCompTarget ? '🤝 Надето на напарнике: ' : '👤 Надето на герое: ') + rtEsc(activeTarget.name) + '</div>' +
                        slotsHtml +
                        '<div style="margin-top:12px; padding-top:10px; border-top:1px solid rgba(51,65,85,0.55);">' +
                            '<div class="rt-panel-title" style="margin-bottom:8px;">📊 Боевой предпросмотр (' + rtEsc(activeTarget.name) + ')</div>' +
                            '<div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px;">' +
                                fmtDelta('HP', oldPrev.hp, newPrev.hp) +
                                fmtDelta('Ближний', oldPrev.meleeDmg, newPrev.meleeDmg) +
                                fmtDelta('Дальний', oldPrev.rangedDmg, newPrev.rangedDmg) +
                                fmtDelta('Защита', oldPrev.defense, newPrev.defense) +
                            '</div>' +
                            (statBadges ? '<div style="margin-top:8px; display:flex; flex-wrap:wrap; gap:5px;">' + statBadges + '</div>' : '') +
                        '</div>' +
                    '</div>' +
                    '<div class="rt-panel">' +
                        '<div class="rt-panel-title">🎒 Общий инвентарь игрока (свободные предметы)</div>' +
                        '<div class="rt-filters" style="margin-bottom:10px;">' +
                            ['all'].concat(RT_EQUIP_SLOTS).map(function(s) {
                                const lbl = s === 'all' ? 'Все' : RT_SLOT_LABELS[s].split(' ')[0];
                                return '<button type="button" class="rt-chip ' + (rtState.equipSlotFilter === s ? 'active' : '') + '" data-rt-action="equip-filter" data-val="' + s + '">' + lbl + '</button>';
                            }).join('') +
                        '</div>' +
                        freeHtml +
                    '</div>' +
                '</div>' +
            '</div>' +
            stickyEquip
        );
    }

    function rtRenderSellTab(playerDos, comps) {
        const owned = [];
        (playerDos.items || []).forEach(function(it, idx) {
            owned.push({ item: it, id: it.id || ('p_' + idx), ownerLabel: it.equipped ? ('Надето на: ' + playerDos.name) : '', equipped: Boolean(it.equipped) });
        });
        comps.forEach(function(c) {
            (c.items || []).forEach(function(it, idx) {
                owned.push({ item: it, id: it.id || (c.id + '_' + idx), ownerLabel: 'Надето на напарнике: ' + c.name, equipped: true });
            });
        });

        const visible = owned.filter(function(entry) { return rtState.sellShowEquipped || !entry.equipped; });
        const cardsHtml = !visible.length
            ? '<div class="rt-panel" style="text-align:center; color:#94a3b8; padding:26px;">Нет предметов для продажи.</div>'
            : '<div class="rt-grid-2">' + visible.map(function(entry) {
                const info = rtGetItemSellInfo(entry.item);
                const selected = !info.nonRefundable && Boolean(rtState.sellSelectedIds[entry.id]);

                let priceBlock = '';
                let actionBtn = '';
                if (info.nonRefundable) {
                    priceBlock = '<div class="rt-pill err">🚫 Товар HoloNet — возврату не подлежит</div>';
                    actionBtn = '<button type="button" class="rt-btn sm" disabled>🚫 Продажа запрещена</button>';
                } else if (info.isUnique) {
                    priceBlock = '<div class="rt-pill warn">✨ Уникальный предмет — цену назначит админ</div>';
                    actionBtn = '<button type="button" class="rt-btn sm ' + (selected ? 'danger' : 'amber') + '" data-rt-action="sell-toggle" data-id="' + rtEsc(entry.id) + '">' + (selected ? '✓ Убрать из продажи' : '💰 Выбрать на продажу') + '</button>';
                } else {
                    priceBlock = '<div style="font-size:12px; color:#94a3b8;">Цена: ' + rtFormatCredits(info.basePrice) + ' ₭ → <strong style="color:#6ee7b7; font-size:14px;">+' + rtFormatCredits(info.sellPrice) + ' ₭ (35%)</strong></div>';
                    actionBtn = '<button type="button" class="rt-btn sm ' + (selected ? 'danger' : 'amber') + '" data-rt-action="sell-toggle" data-id="' + rtEsc(entry.id) + '">' + (selected ? '✓ Убрать из продажи' : '💰 Выбрать на продажу') + '</button>';
                }

                return (
                    '<div class="rt-item-card ' + (info.nonRefundable ? 'nonref' : '') + (selected ? ' selected' : '') + '">' +
                        '<div>' +
                            '<div style="display:flex; justify-content:space-between; gap:8px;">' +
                                '<div style="font-weight:800; font-size:13.5px; color:#fff;">' + rtEsc(entry.item.name) + '</div>' +
                                '<span class="rt-pill">' + rtEsc(RT_SLOT_LABELS[entry.item.slot || 'other'] || 'Предмет') + '</span>' +
                            '</div>' +
                            (entry.equipped ? '<div style="margin-top:6px;"><span class="rt-pill warn">⚠️ ' + rtEsc(entry.ownerLabel) + ' (будет снято)</span></div>' : '') +
                            (entry.item.bonusText ? '<div style="margin-top:6px; font-size:12px; color:#cbd5e1;">' + rtEsc(entry.item.bonusText) + '</div>' : '') +
                        '</div>' +
                        '<div style="display:flex; flex-direction:column; gap:8px; padding-top:8px; border-top:1px solid rgba(51,65,85,0.5);">' +
                            priceBlock + actionBtn +
                        '</div>' +
                    '</div>'
                );
            }).join('') + '</div>';

        const selectedEntries = owned.filter(function(e) { return Boolean(rtState.sellSelectedIds[e.id]) && !rtGetItemSellInfo(e.item).nonRefundable; });
        let guaranteedSum = 0, uniqueCount = 0;
        selectedEntries.forEach(function(e) {
            const info = rtGetItemSellInfo(e.item);
            if (info.isUnique) uniqueCount++; else guaranteedSum += info.sellPrice;
        });

        const stickySell = selectedEntries.length
            ? '<div class="rt-sticky-bar">' +
                  '<div style="flex:1; min-width:220px;">' +
                      '<div style="font-size:13px; font-weight:800; color:#fff;">На продажу: ' + selectedEntries.length + ' шт. · Выплата: ' +
                          '<span style="color:#6ee7b7;">+' + rtFormatCredits(guaranteedSum) + ' ₭</span>' +
                          (uniqueCount ? ' <span style="color:#fde68a;">+ оценка ГМ за ' + uniqueCount + ' уник.</span>' : '') +
                      '</div>' +
                  '</div>' +
                  '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                      '<input type="text" id="rtSellCommentInput" class="rt-input" style="width:210px;" placeholder="Комментарий ГМ (опц.)" value="' + rtEsc(rtState.sellComment) + '">' +
                      '<button type="button" class="rt-btn sm" data-rt-action="sell-clear">Сбросить</button>' +
                      '<button type="button" class="rt-btn success" data-rt-action="submit-sell" ' + (rtState.loading ? 'disabled' : '') + '>📤 Отправить заявку на продажу</button>' +
                  '</div>' +
              '</div>'
            : '';

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div>' +
                        '<h3 class="rt-section-title">💰 Обратная продажа предметов</h3>' +
                        '<p class="rt-section-desc">За стандартные предметы возвращается <strong>35%</strong> от первоначальной цены. Уникальные оценивает администратор. Товары из <strong>HoloNet</strong> возврату не подлежат.</p>' +
                    '</div>' +
                    '<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:#cbd5e1; cursor:pointer;">' +
                        '<input type="checkbox" id="rtSellShowEquippedCb" ' + (rtState.sellShowEquipped ? 'checked' : '') + '> Показывать надетые' +
                    '</label>' +
                '</div>' +
                cardsHtml +
            '</div>' +
            stickySell
        );
    }

    function rtRenderHistoryTab() {
        const reqs = rtState.playerRequests || [];
        const typeLabel = { purchase: '🛒 Покупка (₭)', holonet: '✨ HoloNet (✦)', service: '🔧 Услуга цеха', sell: '💰 Продажа', equip: '🛡️ Экипировка', quest: '🎯 Заявка на квест' };
        const statusPill = function(st) {
            if (st === 'approved') return '<span class="rt-pill ok">✅ Одобрено</span>';
            if (st === 'rejected') return '<span class="rt-pill err">❌ Отклонено</span>';
            return '<span class="rt-pill warn">⏳ Ожидает проверки</span>';
        };

        const listHtml = !reqs.length
            ? '<div class="rt-panel" style="text-align:center; color:#94a3b8; padding:28px;">У тебя пока нет отправленных заявок.</div>'
            : reqs.map(function(r) {
                const dt = r.createdAt ? new Date(r.createdAt).toLocaleString('ru-RU') : '';
                const hasPendingUnique = r.type === 'sell' && r.status === 'pending' && r.payload && (r.payload.items || []).some(function(i) { return i.isUnique; });
                let deltaStr = '';
                if (r.type === 'holonet') {
                    deltaStr = '<span style="color:#fbbf24; font-weight:800;">✦ ' + r.referralsDelta + ' очков</span>';
                } else if (r.type === 'quest') {
                    const ch = r.payload && r.payload.readiness ? r.payload.readiness.chancePct : null;
                    deltaStr = ch !== null ? '<span class="rt-pill cyan">Готовность ' + ch + '%</span>' : '';
                } else if (r.type !== 'equip') {
                    deltaStr = hasPendingUnique
                        ? '<span style="color:#fde68a; font-weight:700;">+' + rtFormatCredits(r.creditsDelta) + ' ₭ + оценка ГМ</span>'
                        : '<span style="color:' + (r.creditsDelta >= 0 ? '#6ee7b7' : '#fde047') + '; font-weight:800;">' + (r.creditsDelta > 0 ? '+' : '') + rtFormatCredits(r.creditsDelta) + ' ₭</span>';
                }
                return (
                    '<div class="rt-req-card ' + rtEsc(r.status) + (r.isGr75 ? ' is-gr75' : '') + '">' +
                        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
                            '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
                                '<span style="font-family:monospace; font-size:12px; color:#7dd3fc; font-weight:800;">' + rtEsc(r.id) + '</span>' +
                                '<span class="rt-pill cyan">' + (typeLabel[r.type] || r.type) + '</span>' +
                                (r.isGr75 ? '<span class="rt-pill purple">🛸 Борт GR-75</span>' : '') +
                                statusPill(r.status) +
                            '</div>' +
                            '<div style="display:flex; align-items:center; gap:10px;">' + deltaStr + '<span style="font-size:11.5px; color:#64748b;">' + rtEsc(dt) + '</span></div>' +
                        '</div>' +
                        '<div style="margin-top:8px; font-size:13px; color:#e2e8f0; line-height:1.45;">' + rtEsc(r.summary) + '</div>' +
                        (r.gmComment ? '<div style="margin-top:6px; font-size:12px; color:#fde68a; padding:6px 10px; border-radius:7px; background:rgba(120,53,15,0.22);">💬 Ответ ГМ: ' + rtEsc(r.gmComment) + '</div>' : '') +
                    '</div>'
                );
            }).join('');

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div><h3 class="rt-section-title">📜 Мои заявки</h3><p class="rt-section-desc">История всех покупок, услуг цеха, заказов с GR-75, продаж и смен экипировки.</p></div>' +
                    '<button type="button" class="rt-btn sm" data-rt-action="refresh-player">🔄 Обновить</button>' +
                '</div>' +
                listHtml +
            '</div>'
        );
    }

    // ==================== GM ADMIN HUB ====================
    function rtRenderGmHub() {
        const pendingCount = rtState.gmRequests.filter(function(r) { return r.status === 'pending'; }).length;
        const pendingGr75Count = rtState.gmRequests.filter(function(r) { return r.status === 'pending' && r.isGr75; }).length;
        const activeCodesCount = rtState.gmCodes.filter(function(c) { return c.active === 'YES'; }).length;
        const players = rtGetPlayerDossiers();

        const railHtml =
            '<aside class="rt-rail">' +
                '<div class="rt-hero-card gm">' +
                    '<div class="rt-hero-name" style="color:#fde68a;">🛡️ Панель ГМ</div>' +
                    '<div class="rt-hero-meta">Управление заявками, GR-75 и личными кодами игроков</div>' +
                    '<div class="rt-kpi-grid cols-3">' +
                        '<div class="rt-kpi"><div class="rt-kpi-label">Ожидают</div><div class="rt-kpi-val gold">' + pendingCount + '</div></div>' +
                        '<div class="rt-kpi"><div class="rt-kpi-label">GR-75</div><div class="rt-kpi-val" style="color:#e879f9;">🛸 ' + pendingGr75Count + '</div></div>' +
                        '<div class="rt-kpi"><div class="rt-kpi-label">Кодов</div><div class="rt-kpi-val green">' + activeCodesCount + '</div></div>' +
                    '</div>' +
                '</div>' +
                '<nav class="rt-nav">' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.gmTab === 'queue' ? 'gm-active' : '') + '" data-rt-action="gm-tab" data-val="queue"><span>📥 Входящие заявки</span>' + (pendingCount ? '<span class="rt-count alert">' + pendingCount + '</span>' : '') + '</button>' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.gmTab === 'codes' ? 'gm-active' : '') + '" data-rt-action="gm-tab" data-val="codes"><span>🔑 Коды игроков</span></button>' +
                    '<button type="button" class="rt-nav-btn ' + (rtState.gmTab === 'settings' ? 'gm-active' : '') + '" data-rt-action="gm-tab" data-val="settings"><span>⚙️ Google Таблица</span></button>' +
                '</nav>' +
                '<div style="margin-top:auto; padding-top:10px; border-top:1px solid rgba(71,85,105,0.4); display:flex; flex-direction:column; gap:7px;">' +
                    '<div style="font-size:10.5px; color:#94a3b8; text-transform:uppercase; font-weight:700;">Проверить от лица игрока</div>' +
                    '<select id="rtGmRailPreviewSelect" class="rt-select" style="font-size:12px;">' +
                        players.map(function(p) { return '<option value="' + rtEsc(p.id) + '">' + rtEsc(p.name) + '</option>'; }).join('') +
                    '</select>' +
                    '<button type="button" class="rt-btn sm primary" data-rt-action="gm-preview-rail">👁️ Открыть как игрок</button>' +
                '</div>' +
            '</aside>';

        let mainHtml = '';
        if (rtState.gmTab === 'queue') mainHtml = rtRenderGmQueueTab(pendingGr75Count);
        else if (rtState.gmTab === 'codes') mainHtml = rtRenderGmCodesTab(players);
        else mainHtml = rtRenderGmSettingsTab();

        return '<div class="rt-hub">' + railHtml + '<section class="rt-main">' + mainHtml + '</section></div>';
    }

    function rtRenderGmQueueTab(pendingGr75Count) {
        const pendingQuestsCount = (rtState.gmRequests || []).filter(function(r) { return r.status === 'pending' && r.type === 'quest'; }).length;
        const list = (rtState.gmRequests || []).filter(function(r) {
            if (rtState.gmQueueFilter === 'gr75') return r.status === 'pending' && r.isGr75;
            if (rtState.gmQueueFilter === 'quest') return r.status === 'pending' && r.type === 'quest';
            if (rtState.gmQueueFilter === 'pending') return r.status === 'pending';
            return true;
        });
        const typeLabel = { purchase: '🛒 Покупка (₭)', holonet: '✨ HoloNet (✦)', service: '🔧 Услуга цеха', sell: '💰 Продажа', equip: '🛡️ Экипировка', quest: '🎯 Заявка на квест' };

        const cardsHtml = !list.length
            ? '<div class="rt-panel" style="text-align:center; color:#94a3b8; padding:28px;">Заявок в выбранном фильтре нет.</div>'
            : list.map(function(r) {
                const dos = rtGetDossier(r.dossierId);
                const curCredits = dos ? rtParseCredits(dos.credits) : 0;
                const curRefs = dos ? rtParseIntSafe(dos.referrals) : 0;
                const curRating = dos ? rtParseIntSafe(dos.rating) : 0;
                const dt = r.createdAt ? new Date(r.createdAt).toLocaleString('ru-RU') : '';
                const isPending = r.status === 'pending';

                let detailHtml = '';
                let computedCreditsDelta = Number(r.creditsDelta) || 0;
                let computedRefsDelta = Number(r.referralsDelta) || 0;

                if (r.type === 'purchase' || r.type === 'holonet' || r.type === 'service') {
                    const items = (r.payload && r.payload.items) || [];
                    detailHtml = '<div style="margin-top:8px; display:flex; flex-direction:column; gap:5px;">' +
                        items.map(function(it) {
                            const reqR = Number(it.minRating || 0);
                            const rOk = curRating >= reqR;
                            const priceStr = r.type === 'holonet'
                                ? ('−✦ ' + ((Number(it.unitPrice) || 0) * (it.qty || 1)) + ' очк.')
                                : ('−' + rtFormatCredits((Number(it.unitPrice) || 0) * (it.qty || 1)) + ' ₭');
                            return '<div style="font-size:12.5px; display:flex; justify-content:space-between; gap:8px; padding:5px 8px; background:rgba(4,9,18,0.65); border-radius:6px;">' +
                                '<span>• <b>' + rtEsc(it.name) + '</b> ×' + (it.qty || 1) +
                                    (it.isGr75 ? ' <span class="rt-pill purple">🛸 GR-75</span>' : '') +
                                    (it.isService ? ' <span class="rt-pill warn">🔧 Услуга</span>' : '') +
                                    (reqR > 0 ? ' <span style="color:' + (rOk ? '#6ee7b7' : '#f87171') + ';">(⭐ ' + reqR + '+ ' + (rOk ? '✓' : '⚠️') + ')</span>' : '') +
                                '</span>' +
                                '<span style="color:' + (r.type === 'holonet' ? '#fbbf24' : '#fde047') + '; font-weight:700; white-space:nowrap;">' + priceStr + '</span>' +
                            '</div>';
                        }).join('') +
                    '</div>';
                } else if (r.type === 'sell') {
                    const items = (r.payload && r.payload.items) || [];
                    const drafts = rtState.gmPriceDrafts[r.id] || {};
                    let sumPayout = 0;
                    detailHtml = '<div style="margin-top:8px; display:flex; flex-direction:column; gap:6px;">' +
                        items.map(function(it, idx) {
                            const key = it.itemId || ('idx_' + idx);
                            const savedOverride = r.gmPriceOverrides && r.gmPriceOverrides[key];
                            const draftVal = drafts[key] !== undefined ? drafts[key] : (savedOverride !== undefined ? savedOverride : (it.isUnique ? '' : it.sellPrice));
                            const numVal = Number(draftVal) || 0;
                            sumPayout += numVal;
                            return '<div style="font-size:12.5px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:6px 9px; background:rgba(4,9,18,0.65); border-radius:7px;">' +
                                '<div>• <b>' + rtEsc(it.name) + '</b> ' +
                                    (it.isUnique
                                        ? '<span class="rt-pill warn">✨ Уникальный</span>'
                                        : '<span style="color:#94a3b8;">(база ' + rtFormatCredits(it.basePrice) + ' ₭ → 35% = ' + rtFormatCredits(it.sellPrice) + ' ₭)</span>') +
                                '</div>' +
                                (isPending
                                    ? '<div style="display:flex; align-items:center; gap:6px;">' +
                                          '<span style="font-size:11.5px; color:#fde68a;">Цена выкупа (₭):</span>' +
                                          '<input type="number" min="0" class="rt-input" style="width:115px; padding:4px 8px;" data-rt-gm-price="' + rtEsc(r.id) + '" data-item-key="' + rtEsc(key) + '" placeholder="' + (it.isUnique ? 'Назначь цену' : String(it.sellPrice)) + '" value="' + rtEsc(draftVal) + '">' +
                                      '</div>'
                                    : '<span style="color:#6ee7b7; font-weight:800;">+' + rtFormatCredits(numVal) + ' ₭</span>') +
                            '</div>';
                        }).join('') +
                    '</div>';
                    computedCreditsDelta = sumPayout;
                } else if (r.type === 'equip') {
                    const diffs = (r.payload && r.payload.diffs) || [];
                    detailHtml = '<div style="margin-top:8px; display:flex; flex-direction:column; gap:4px;">' +
                        diffs.map(function(d) {
                            return '<div style="font-size:12.5px; padding:5px 8px; background:rgba(4,9,18,0.65); border-radius:6px;">• <b>' + rtEsc(d.targetName) + '</b> [' + rtEsc(d.slotLabel) + ']: <span style="color:#94a3b8;">' + rtEsc(d.oldItemName) + '</span> → <span style="color:#6ee7b7; font-weight:700;">' + rtEsc(d.newItemName) + '</span></div>';
                        }).join('') +
                    '</div>';
                } else if (r.type === 'quest') {
                    const qp = r.payload || {};
                    const rd = qp.readiness || null;
                    const rews = Array.isArray(qp.rewards) ? qp.rewards : [];
                    detailHtml = '<div style="margin-top:8px; display:flex; flex-direction:column; gap:6px; font-size:12.5px;">' +
                        '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">' +
                            (qp.contractCode ? '<span class="rt-pill cyan">' + rtEsc(qp.contractCode) + '</span>' : '') +
                            (qp.catName ? '<span class="rt-pill">' + rtEsc(qp.catName) + '</span>' : '') +
                            (qp.diffName ? '<span class="rt-pill ' + (qp.diffId === 'deadly' ? 'err' : (qp.diffId === 'hard' ? 'warn' : 'ok')) + '">Сложность: ' + rtEsc(qp.diffName) + '</span>' : '') +
                            (rd ? '<span class="rt-pill cyan">📡 Боеготовность: ' + rd.chancePct + '% (' + rtEsc(rd.verdict || '') + ')</span>' : '') +
                        '</div>' +
                        '<div style="padding:7px 9px; background:rgba(4,9,18,0.68); border-radius:7px; line-height:1.45;">' +
                            '<div><b>Формат:</b> ' + (qp.partyMode === 'group' ? ('👥 Группа' + (qp.partyMembers ? ' (' + rtEsc(qp.partyMembers) + ')' : '')) : '👤 Соло') + ' · <b>Локация:</b> ' + rtEsc(qp.location || 'На усмотрение КМ') + '</div>' +
                            (qp.goal ? '<div style="margin-top:4px;"><b>Цель / завязка:</b> ' + rtEsc(qp.goal) + '</div>' : '') +
                        '</div>' +
                        (rews.length
                            ? '<div style="padding:7px 9px; background:rgba(120,53,15,0.18); border:1px solid rgba(251,191,36,0.35); border-radius:7px;">' +
                                  '<div style="font-size:11px; color:#fde68a; font-weight:800; text-transform:uppercase; margin-bottom:4px;">🏆 Запрошенные награды</div>' +
                                  rews.map(function(rw) {
                                      return '<div style="margin-top:2px;">• <b style="color:#fde68a;">' + rtEsc(rw.label) + ':</b> <span style="color:#f8fafc;">' + rtEsc(rw.detail) + '</span></div>';
                                  }).join('') +
                              '</div>'
                            : '') +
                        (rd && ((rd.strengths && rd.strengths.length) || (rd.weaknesses && rd.weaknesses.length))
                            ? '<div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; font-size:11.5px;">' +
                                  '<div style="padding:6px 8px; background:rgba(6,78,59,0.2); border-radius:6px; color:#a7f3d0;"><b>Сильные:</b> ' + rtEsc((rd.strengths || []).join('; ') || '—') + '</div>' +
                                  '<div style="padding:6px 8px; background:rgba(127,29,29,0.2); border-radius:6px; color:#fecaca;"><b>Риски:</b> ' + rtEsc((rd.weaknesses || []).join('; ') || '—') + '</div>' +
                              '</div>'
                            : '') +
                    '</div>';
                }

                const gr75Box = (r.isGr75 && isPending)
                    ? '<div class="rt-gr75-alert-box">🛸 УВЕДОМЛЕНИЕ О ПОКУПКЕ НА БОРТУ GR-75! Проверь, находится ли персонаж на планете стоянки судна, и прими решение: подтвердить доступ или отказать.</div>'
                    : '';

                const gmCommentVal = rtState.gmCommentDrafts[r.id] !== undefined ? rtState.gmCommentDrafts[r.id] : (r.gmComment || '');
                const playerComment = r.payload && r.payload.comment ? r.payload.comment : '';
                const totalLabel = r.type === 'holonet'
                    ? '<span style="font-size:12.5px; font-weight:800; color:#fbbf24;">Итог: ✦ ' + computedRefsDelta + ' очк.</span>'
                    : (r.type !== 'equip' && r.type !== 'quest'
                        ? '<span style="font-size:12.5px; font-weight:800; color:' + (computedCreditsDelta >= 0 ? '#6ee7b7' : '#fde047') + ';">Итог: ' + (computedCreditsDelta > 0 ? '+' : '') + rtFormatCredits(computedCreditsDelta) + ' ₭</span>'
                        : '');

                return (
                    '<div class="rt-req-card ' + rtEsc(r.status) + (r.isGr75 ? ' is-gr75' : '') + '">' +
                        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
                            '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
                                '<span style="font-family:monospace; font-size:12px; color:#7dd3fc; font-weight:800;">' + rtEsc(r.id) + '</span>' +
                                '<strong style="color:#fff; font-size:14px;">' + rtEsc(r.playerName) + '</strong>' +
                                '<span class="rt-pill cyan">' + (typeLabel[r.type] || r.type) + '</span>' +
                                (r.isGr75 ? '<span class="rt-pill purple">🛸 GR-75</span>' : '') +
                                (dos ? '<span class="rt-pill">' + rtFormatCredits(curCredits) + ' ₭ · ✦ ' + curRefs + ' · ⭐ ' + curRating + '</span>' : '<span class="rt-pill err">Досье не найдено</span>') +
                            '</div>' +
                            '<span style="font-size:11.5px; color:#64748b;">' + rtEsc(dt) + '</span>' +
                        '</div>' +
                        gr75Box +
                        detailHtml +
                        (playerComment ? '<div style="margin-top:7px; font-size:12px; color:#bae6fd;">📝 От игрока: ' + rtEsc(playerComment) + '</div>' : '') +
                        (isPending
                            ? '<div style="margin-top:10px; padding-top:10px; border-top:1px solid rgba(51,65,85,0.55); display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">' +
                                  '<input type="text" class="rt-input" style="flex:1; min-width:200px;" data-rt-gm-comment="' + rtEsc(r.id) + '" placeholder="Комментарий игроку (опц.)" value="' + rtEsc(gmCommentVal) + '">' +
                                  '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
                                      totalLabel +
                                      '<button type="button" class="rt-btn sm danger" data-rt-action="gm-reject" data-id="' + rtEsc(r.id) + '" ' + (rtState.loading ? 'disabled' : '') + '>' + (r.isGr75 ? '🚫 Отказать в доступе GR-75' : '❌ Отклонить') + '</button>' +
                                      '<button type="button" class="rt-btn sm success" data-rt-action="gm-approve" data-id="' + rtEsc(r.id) + '" ' + (rtState.loading ? 'disabled' : '') + '>' + (r.type === 'quest' ? '✅ Принять квест' : (r.isGr75 ? '✅ Подтвердить GR-75 и одобрить' : '✅ Одобрить и применить')) + '</button>' +
                                  '</div>' +
                              '</div>'
                            : '<div style="margin-top:8px; font-size:12px; color:#94a3b8;">Статус: <b>' + (r.status === 'approved' ? '✅ Одобрено' : '❌ Отклонено') + '</b>' + (r.gmComment ? ' · Комментарий: ' + rtEsc(r.gmComment) : '') + '</div>') +
                    '</div>'
                );
            }).join('');

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div><h3 class="rt-section-title">📥 Входящие заявки игроков</h3><p class="rt-section-desc">После одобрения изменения сразу применяются к досье. Затем нажми «Опубликовать правки» в верхней админ-панели сайта.</p></div>' +
                    '<div style="display:flex; gap:7px; align-items:center; flex-wrap:wrap;">' +
                        '<button type="button" class="rt-chip ' + (rtState.gmQueueFilter === 'pending' ? 'active' : '') + '" data-rt-action="gm-qfilter" data-val="pending">⏳ Ожидают</button>' +
                        '<button type="button" class="rt-chip ' + (rtState.gmQueueFilter === 'quest' ? 'active-amber' : '') + '" data-rt-action="gm-qfilter" data-val="quest">🎯 Квесты (' + pendingQuestsCount + ')</button>' +
                        '<button type="button" class="rt-chip ' + (rtState.gmQueueFilter === 'gr75' ? 'active-purple' : '') + '" data-rt-action="gm-qfilter" data-val="gr75">🛸 GR-75 (' + pendingGr75Count + ')</button>' +
                        '<button type="button" class="rt-chip ' + (rtState.gmQueueFilter === 'all' ? 'active' : '') + '" data-rt-action="gm-qfilter" data-val="all">📋 Все</button>' +
                        '<button type="button" class="rt-btn sm" data-rt-action="gm-refresh">🔄 Обновить</button>' +
                    '</div>' +
                '</div>' +
                cardsHtml +
            '</div>'
        );
    }

    function rtRenderGmCodesTab(players) {
        const codeByDossier = {};
        (rtState.gmCodes || []).forEach(function(c) { codeByDossier[c.dossierId] = c; });

        const rows = players.map(function(p) {
            const c = codeByDossier[p.id];
            const isActive = c && c.active === 'YES';
            const revealed = Boolean(rtState.revealedCodes[p.id]);
            const codeDisplay = isActive
                ? (revealed ? '<code style="color:#6ee7b7; font-weight:800; font-size:13px;">' + rtEsc(c.code) + '</code>' : '<code style="color:#94a3b8;">DT-••••-••••</code>')
                : (c && c.active === 'REVOKED' ? '<span class="rt-pill err">Отозван</span>' : '<span class="rt-pill">Не выдан</span>');

            return (
                '<tr>' +
                    '<td><strong style="color:#fff;">' + rtEsc(p.name) + '</strong><div style="font-size:11px; color:#64748b;">' + rtEsc(p.factionName && p.factionName !== 'Нет' ? p.factionName : 'Нейтралы') + ' · ' + rtFormatCredits(rtParseCredits(p.credits)) + ' ₭ · ✦ ' + rtParseIntSafe(p.referrals) + ' · ⭐ ' + rtParseIntSafe(p.rating) + '</div></td>' +
                    '<td>' + codeDisplay + '</td>' +
                    '<td style="text-align:right; white-space:nowrap;">' +
                        (isActive ? '<button type="button" class="rt-btn sm" data-rt-action="gm-reveal-code" data-id="' + rtEsc(p.id) + '">' + (revealed ? '🙈' : '👁️') + '</button> ' : '') +
                        (isActive ? '<button type="button" class="rt-btn sm" data-rt-action="gm-copy-code" data-id="' + rtEsc(p.id) + '">📋 Копировать</button> ' : '') +
                        '<button type="button" class="rt-btn sm primary" data-rt-action="gm-issue-code" data-id="' + rtEsc(p.id) + '">' + (isActive ? '♻️ Перевыпустить' : '🎲 Выдать код') + '</button> ' +
                        (isActive ? '<button type="button" class="rt-btn sm danger" data-rt-action="gm-revoke-code" data-id="' + rtEsc(p.id) + '">🚫</button>' : '') +
                    '</td>' +
                '</tr>'
            );
        }).join('');

        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div><h3 class="rt-section-title">🔑 Личные коды доступа игроков</h3><p class="rt-section-desc">Новые игроки появляются здесь автоматически. Коды хранятся только в твоей закрытой Google Таблице.</p></div>' +
                    '<button type="button" class="rt-btn sm" data-rt-action="gm-refresh">🔄 Обновить</button>' +
                '</div>' +
                '<div class="rt-panel" style="padding:0; overflow-x:auto;">' +
                    '<table class="rt-table">' +
                        '<thead><tr><th>Персонаж</th><th>Код доступа</th><th style="text-align:right;">Действия</th></tr></thead>' +
                        '<tbody>' + rows + '</tbody>' +
                    '</table>' +
                '</div>' +
            '</div>'
        );
    }

    function rtRenderGmSettingsTab() {
        const curUrl = rtGetScriptUrl();
        const curKey = rtGetGmKey();
        const demo = rtIsDemoMode();
        return (
            '<div class="rt-scroll">' +
                '<div class="rt-section-head">' +
                    '<div><h3 class="rt-section-title">⚙️ Подключение Google Таблицы (только для ГМ)</h3><p class="rt-section-desc">Игроки эту вкладку и упоминания Google Таблицы не видят. Секретный ключ ГМ хранится только в твоём браузере.</p></div>' +
                '</div>' +
                '<div class="rt-panel" style="max-width:720px; display:flex; flex-direction:column; gap:12px;">' +
                    '<div>' +
                        '<div style="font-size:12px; color:#7dd3fc; font-weight:700; margin-bottom:4px;">URL веб-приложения Google Apps Script (заканчивается на /exec)</div>' +
                        '<input type="url" id="rtSetScriptUrl" class="rt-input" style="width:100%;" placeholder="https://script.google.com/macros/s/.../exec" value="' + rtEsc(curUrl) + '">' +
                    '</div>' +
                    '<div>' +
                        '<div style="font-size:12px; color:#fde68a; font-weight:700; margin-bottom:4px;">Секретный ключ ГМ (GM_SECRET_KEY из скрипта)</div>' +
                        '<input type="password" id="rtSetGmKey" class="rt-input" style="width:100%;" placeholder="Введи пароль, который указан в GM_SECRET_KEY" value="' + rtEsc(curKey) + '">' +
                    '</div>' +
                    '<label style="display:inline-flex; align-items:center; gap:8px; font-size:13px; color:#cbd5e1; cursor:pointer;">' +
                        '<input type="checkbox" id="rtSetDemoCb" ' + (demo ? 'checked' : '') + '> 🧪 Включить локальный Демо-режим (тест без Google Таблицы)' +
                    '</label>' +
                    '<div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:4px;">' +
                        '<button type="button" class="rt-btn primary" data-rt-action="gm-save-settings">💾 Сохранить настройки</button>' +
                        '<button type="button" class="rt-btn success" data-rt-action="gm-test-conn">🔌 Проверить связь</button>' +
                    '</div>' +
                '</div>' +
            '</div>'
        );
    }

    // ==================== EVENT BINDINGS ====================
    function rtBindEvents(root) {
        const loginForm = root.querySelector('#rtLoginForm');
        if (loginForm) {
            loginForm.addEventListener('submit', async function(e) {
                e.preventDefault();
                const code = (root.querySelector('#rtCodeInput').value || '').trim().toUpperCase();
                if (!code) return;
                rtState.authCode = code;
                rtState.loading = true;
                rtRender();
                const res = await rtApiCall({ action: 'auth_player', code: code });
                rtState.loading = false;
                if (!res || !res.ok) {
                    rtToast((res && res.error) || 'Не удалось войти', true);
                    rtRender();
                    return;
                }
                rtState.playerDossierId = res.dossierId;
                rtState.playerRequests = res.requests || [];
                rtState.equipDraft = null;
                rtState.equipTargetId = res.dossierId;
                try { sessionStorage.setItem(RT_SESSION_CODE_KEY, code); } catch (err) {}
                rtToast('Добро пожаловать, ' + (res.playerName || 'игрок') + '!');
                rtRender();
            });
        }

        const bindSearch = function(sel, prop) {
            const inp = root.querySelector(sel);
            if (!inp) return;
            inp.addEventListener('input', function(e) {
                rtState[prop] = e.target.value;
                rtRender();
                const el = document.querySelector(sel);
                if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
            });
        };
        bindSearch('#rtShopSearchInput', 'shopSearch');
        bindSearch('#rtHoloSearchInput', 'holoSearch');

        const bindVal = function(sel, prop) {
            const el = root.querySelector(sel);
            if (el) el.addEventListener('input', function(e) { rtState[prop] = e.target.value; });
        };
        bindVal('#rtShopCommentInput', 'shopComment');
        bindVal('#rtHoloCommentInput', 'holoComment');
        bindVal('#rtEquipCommentInput', 'equipComment');
        bindVal('#rtSellCommentInput', 'sellComment');

        const shopOnlyR = root.querySelector('#rtShopOnlyRatingCb');
        if (shopOnlyR) shopOnlyR.addEventListener('change', function(e) { rtState.shopOnlyRatingOk = e.target.checked; rtRender(); });

        const sellShowEq = root.querySelector('#rtSellShowEquippedCb');
        if (sellShowEq) sellShowEq.addEventListener('change', function(e) { rtState.sellShowEquipped = e.target.checked; rtRender(); });

        root.querySelectorAll('[data-rt-gm-price]').forEach(function(inp) {
            inp.addEventListener('input', function() {
                const rid = inp.getAttribute('data-rt-gm-price');
                const key = inp.getAttribute('data-item-key');
                if (!rtState.gmPriceDrafts[rid]) rtState.gmPriceDrafts[rid] = {};
                rtState.gmPriceDrafts[rid][key] = inp.value;
            });
        });
        root.querySelectorAll('[data-rt-gm-comment]').forEach(function(inp) {
            inp.addEventListener('input', function() {
                rtState.gmCommentDrafts[inp.getAttribute('data-rt-gm-comment')] = inp.value;
            });
        });

        root.querySelectorAll('[data-rt-action]').forEach(function(btn) {
            btn.addEventListener('click', function() {
                rtHandleAction(btn.getAttribute('data-rt-action'), btn.getAttribute('data-val'), btn.getAttribute('data-id'), btn.getAttribute('data-slot'), root);
            });
        });
    }

    async function rtHandleAction(action, val, id, slot, root) {
        if (action === 'close') {
            rtState.open = false;
            if (window.location.hash === '#datapad' || window.location.hash === '#requests') {
                try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
            }
            rtRender();
            return;
        }
        if (action === 'switch-view') {
            rtState.viewMode = val;
            if (val === 'gm') await rtLoadGmData();
            rtRender();
            return;
        }
        if (action === 'gm-preview-player' || action === 'gm-preview-rail') {
            const sel = root.querySelector(action === 'gm-preview-player' ? '#rtGmPreviewSelect' : '#rtGmRailPreviewSelect');
            if (sel && sel.value) {
                rtState.playerDossierId = sel.value;
                rtState.equipDraft = null;
                rtState.equipTargetId = sel.value;
                rtState.viewMode = 'player';
                rtState.playerTab = 'shop';
                rtState.playerRequests = rtState.gmRequests.filter(function(r) { return r.dossierId === sel.value; });
                rtRender();
            }
            return;
        }
        if (action === 'logout') {
            rtState.playerDossierId = '';
            rtState.authCode = '';
            rtState.cart = {};
            rtState.holoCart = {};
            rtState.sellSelectedIds = {};
            rtState.equipDraft = null;
            try { sessionStorage.removeItem(RT_SESSION_CODE_KEY); } catch (e) {}
            rtRender();
            return;
        }
        if (action === 'player-tab') { rtState.playerTab = val; rtRender(); return; }
        if (action === 'open-quest-form') {
            rtState.open = false;
            rtRender();
            if (typeof questsUiState === 'object' && questsUiState) questsUiState.formOpen = true;
            if (typeof navigate === 'function') navigate('database:quests');
            setTimeout(function() {
                const el = document.getElementById('questApplicationPanel') || document.getElementById('questsBriefingSection');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 120);
            return;
        }
        if (action === 'gm-tab') { rtState.gmTab = val; rtRender(); return; }
        if (action === 'gm-qfilter') { rtState.gmQueueFilter = val; rtRender(); return; }
        if (action === 'shop-ch') { rtState.shopChannel = val; rtState.shopSub = 'all'; rtRender(); return; }
        if (action === 'shop-sub') { rtState.shopSub = val; rtRender(); return; }
        if (action === 'holo-sub') { rtState.holoSub = val; rtRender(); return; }

        if (action === 'cart-inc') { rtState.cart[id] = (Number(rtState.cart[id]) || 0) + 1; rtRender(); return; }
        if (action === 'cart-dec') {
            const n = (Number(rtState.cart[id]) || 0) - 1;
            if (n <= 0) delete rtState.cart[id]; else rtState.cart[id] = n;
            rtRender(); return;
        }
        if (action === 'cart-clear') { rtState.cart = {}; rtRender(); return; }

        if (action === 'holo-inc') { rtState.holoCart[id] = (Number(rtState.holoCart[id]) || 0) + 1; rtRender(); return; }
        if (action === 'holo-dec') {
            const n = (Number(rtState.holoCart[id]) || 0) - 1;
            if (n <= 0) delete rtState.holoCart[id]; else rtState.holoCart[id] = n;
            rtRender(); return;
        }
        if (action === 'holo-clear') { rtState.holoCart = {}; rtRender(); return; }

        if (action === 'refresh-player') {
            if (!rtState.authCode) { rtToast('Вы в режиме предпросмотра ГМ'); return; }
            const res = await rtApiCall({ action: 'get_player_requests', code: rtState.authCode });
            if (res && res.ok) { rtState.playerRequests = res.requests || []; rtToast('Статусы заявок обновлены'); }
            else rtToast((res && res.error) || 'Ошибка обновления', true);
            rtRender(); return;
        }

        // Submit Credit Purchase / Workshop Service / GR-75
        if (action === 'submit-purchase') {
            const dos = rtGetDossier(rtState.playerDossierId);
            if (!dos) return;
            const rating = rtParseIntSafe(dos.rating);
            const credits = rtParseCredits(dos.credits);
            const catalog = rtGetShopCatalog();
            const items = [];
            let totalCost = 0;
            let hasGr75 = false;
            let allServices = true;
            const channelNames = [];

            for (const itemId of Object.keys(rtState.cart)) {
                const qty = Number(rtState.cart[itemId]) || 0;
                if (qty <= 0) continue;
                const tpl = catalog.find(function(c) { return c.id === itemId; });
                if (!tpl) continue;
                const facAcc = rtGetItemFactionAccess(tpl, dos);
                if (!facAcc.allowed) { rtToast('Недоступно вашей фракции: ' + tpl.name, true); return; }
                if (tpl.minRating > 0 && rating < tpl.minRating) { rtToast('Недостаточно рейтинга: ' + tpl.name, true); return; }
                if (tpl.isGr75) hasGr75 = true;
                if (!tpl.isService) allServices = false;
                if (channelNames.indexOf(tpl.channel) === -1) channelNames.push(tpl.channel);
                totalCost += tpl.price * qty;
                items.push({
                    shopItemId: tpl.id,
                    name: tpl.name,
                    qty: qty,
                    unitPrice: tpl.price,
                    minRating: tpl.minRating,
                    isGr75: tpl.isGr75,
                    isService: tpl.isService,
                    template: tpl
                });
            }
            if (!items.length) return;
            if (totalCost > credits) { rtToast('Недостаточно кредитов!', true); return; }
            if (!rtState.authCode) { rtToast('Для отправки заявки нужно войти по личному коду игрока.', true); return; }

            const reqType = allServices ? 'service' : 'purchase';
            const chLabelMap = { supply: 'Снабжение', workshop: 'Инженерный цех', factions: 'Арсенал фракции', shadow: 'Чёрный рынок', gr75: 'Борт GR-75' };
            const channelLabel = channelNames.map(function(c) { return chLabelMap[c] || c; }).join(', ');
            const summary = (allServices ? 'Услуги цеха: ' : (hasGr75 ? '🛸 Борт GR-75 / Покупка: ' : 'Покупка: ')) +
                items.map(function(i) { return i.name + ' ×' + i.qty; }).join(', ') + ' (' + rtFormatCredits(totalCost) + ' ₭)';

            rtState.loading = true; rtRender();
            const res = await rtApiCall({
                action: 'submit_request',
                code: rtState.authCode,
                playerName: dos.name,
                type: reqType,
                channelLabel: channelLabel,
                isGr75: hasGr75,
                currency: 'credits',
                summary: summary,
                creditsDelta: -totalCost,
                referralsDelta: 0,
                payload: { items: items, totalCost: totalCost, isGr75: hasGr75, playerRatingAtSubmit: rating, comment: rtState.shopComment }
            });
            rtState.loading = false;
            if (res && res.ok) {
                rtState.cart = {};
                rtState.shopComment = '';
                if (res.request) rtState.playerRequests.unshift(res.request);
                rtState.playerTab = 'history';
                rtToast(hasGr75 ? '🛸 Заявка с Борта GR-75 отправлена! Администратор получил уведомление и проверит доступ.' : '✅ Заявка отправлена администратору!');
            } else {
                rtToast((res && res.error) || 'Ошибка отправки', true);
            }
            rtRender(); return;
        }

        // Submit HoloNet Purchase (Referral Points)
        if (action === 'submit-holonet') {
            const dos = rtGetDossier(rtState.playerDossierId);
            if (!dos) return;
            const referrals = rtParseIntSafe(dos.referrals);
            const catalog = rtGetShopCatalog();
            const items = [];
            let totalPts = 0;

            for (const itemId of Object.keys(rtState.holoCart)) {
                const qty = Number(rtState.holoCart[itemId]) || 0;
                if (qty <= 0) continue;
                const tpl = catalog.find(function(c) { return c.id === itemId && c.channel === 'holonet'; });
                if (!tpl) continue;
                totalPts += tpl.price * qty;
                items.push({ shopItemId: tpl.id, name: tpl.name, qty: qty, unitPrice: tpl.price, minRating: 0, isGr75: false, isService: false, template: tpl });
            }
            if (!items.length) return;
            if (totalPts > referrals) { rtToast('Недостаточно очков рефералов!', true); return; }
            if (!rtState.authCode) { rtToast('Для отправки заявки нужно войти по личному коду игрока.', true); return; }

            const summary = 'HoloNet (без возврата): ' + items.map(function(i) { return i.name + ' ×' + i.qty; }).join(', ') + ' (✦ ' + totalPts + ' очков)';
            rtState.loading = true; rtRender();
            const res = await rtApiCall({
                action: 'submit_request',
                code: rtState.authCode,
                playerName: dos.name,
                type: 'holonet',
                channelLabel: 'HoloNet (Очки реф.)',
                isGr75: false,
                currency: 'referrals',
                summary: summary,
                creditsDelta: 0,
                referralsDelta: -totalPts,
                payload: { items: items, totalPoints: totalPts, nonRefundable: true, comment: rtState.holoComment }
            });
            rtState.loading = false;
            if (res && res.ok) {
                rtState.holoCart = {};
                rtState.holoComment = '';
                if (res.request) rtState.playerRequests.unshift(res.request);
                rtState.playerTab = 'history';
                rtToast('✨ Заявка HoloNet отправлена администратору!');
            } else {
                rtToast((res && res.error) || 'Ошибка отправки', true);
            }
            rtRender(); return;
        }

        // Equipment actions
        if (action === 'equip-target') { rtState.equipTargetId = id; rtRender(); return; }
        if (action === 'equip-filter') { rtState.equipSlotFilter = val; rtRender(); return; }
        if (action === 'equip-reset') { rtState.equipDraft = null; rtRender(); return; }
        if (action === 'equip-unequip') {
            const dos = rtGetDossier(rtState.playerDossierId);
            const draft = rtEnsureEquipDraft(dos);
            if (draft && draft.assignments[id]) {
                draft.assignments[id] = { ownerId: dos.id, equipped: false, slot: draft.itemsById[id].slot || 'other' };
            }
            rtRender(); return;
        }
        if (action === 'equip-put' || action === 'equip-put-custom') {
            const dos = rtGetDossier(rtState.playerDossierId);
            const draft = rtEnsureEquipDraft(dos);
            let targetSlot = slot;
            if (action === 'equip-put-custom') {
                const sel = root.querySelector('[data-rt-slot-pick="' + id + '"]');
                targetSlot = sel ? sel.value : 'artifact';
            }
            if (draft && draft.assignments[id] && RT_EQUIP_SLOTS.indexOf(targetSlot) !== -1) {
                Object.keys(draft.assignments).forEach(function(otherId) {
                    const a = draft.assignments[otherId];
                    if (a && a.equipped && a.ownerId === rtState.equipTargetId && a.slot === targetSlot) {
                        draft.assignments[otherId] = { ownerId: dos.id, equipped: false, slot: draft.itemsById[otherId].slot || targetSlot };
                    }
                });
                draft.assignments[id] = { ownerId: rtState.equipTargetId, equipped: true, slot: targetSlot };
            }
            rtRender(); return;
        }
        if (action === 'submit-equip') {
            const dos = rtGetDossier(rtState.playerDossierId);
            const draft = rtEnsureEquipDraft(dos);
            const diffs = rtComputeEquipDiffs(dos, draft);
            if (!diffs.length) return;
            if (!rtState.authCode) { rtToast('Для отправки заявки нужно войти по личному коду игрока.', true); return; }

            rtState.loading = true; rtRender();
            const summary = 'Смена экипировки: ' + diffs.map(function(d) { return d.targetName + ' [' + d.slotLabel + '] → ' + d.newItemName; }).join('; ');
            const res = await rtApiCall({
                action: 'submit_request',
                code: rtState.authCode,
                playerName: dos.name,
                type: 'equip',
                channelLabel: 'Экипировка',
                isGr75: false,
                currency: 'none',
                summary: summary,
                creditsDelta: 0,
                referralsDelta: 0,
                payload: { assignments: draft.assignments, diffs: diffs, comment: rtState.equipComment }
            });
            rtState.loading = false;
            if (res && res.ok) {
                rtState.equipComment = '';
                if (res.request) rtState.playerRequests.unshift(res.request);
                rtState.playerTab = 'history';
                rtToast('✅ Заявка на смену экипировки отправлена!');
            } else {
                rtToast((res && res.error) || 'Ошибка отправки', true);
            }
            rtRender(); return;
        }

        // Sell actions
        if (action === 'sell-toggle') {
            if (rtState.sellSelectedIds[id]) delete rtState.sellSelectedIds[id];
            else rtState.sellSelectedIds[id] = true;
            rtRender(); return;
        }
        if (action === 'sell-clear') { rtState.sellSelectedIds = {}; rtRender(); return; }
        if (action === 'submit-sell') {
            const dos = rtGetDossier(rtState.playerDossierId);
            if (!dos) return;
            const comps = rtGetPlayerCompanions(dos);
            const pool = [];
            (dos.items || []).forEach(function(it, idx) { pool.push({ item: it, id: it.id || ('p_' + idx) }); });
            comps.forEach(function(c) { (c.items || []).forEach(function(it, idx) { pool.push({ item: it, id: it.id || (c.id + '_' + idx) }); }); });

            const items = [];
            let guaranteedSum = 0, uniqueCount = 0;
            pool.forEach(function(entry) {
                if (!rtState.sellSelectedIds[entry.id]) return;
                const info = rtGetItemSellInfo(entry.item);
                if (info.nonRefundable) return;
                if (info.isUnique) uniqueCount++; else guaranteedSum += info.sellPrice;
                items.push({ itemId: entry.id, name: entry.item.name, isUnique: info.isUnique, basePrice: info.basePrice, sellPrice: info.isUnique ? 0 : info.sellPrice });
            });
            if (!items.length) return;
            if (!rtState.authCode) { rtToast('Для отправки заявки нужно войти по личному коду игрока.', true); return; }

            rtState.loading = true; rtRender();
            const summary = 'Продажа: ' + items.map(function(i) { return i.name + (i.isUnique ? ' (уник.)' : ' (+' + rtFormatCredits(i.sellPrice) + ' ₭)'); }).join(', ');
            const res = await rtApiCall({
                action: 'submit_request',
                code: rtState.authCode,
                playerName: dos.name,
                type: 'sell',
                channelLabel: 'Выкуп (35%)',
                isGr75: false,
                currency: 'credits',
                summary: summary,
                creditsDelta: guaranteedSum,
                referralsDelta: 0,
                payload: { items: items, guaranteedSum: guaranteedSum, uniqueCount: uniqueCount, comment: rtState.sellComment }
            });
            rtState.loading = false;
            if (res && res.ok) {
                rtState.sellSelectedIds = {};
                rtState.sellComment = '';
                if (res.request) rtState.playerRequests.unshift(res.request);
                rtState.playerTab = 'history';
                rtToast('✅ Заявка на продажу отправлена!');
            } else {
                rtToast((res && res.error) || 'Ошибка отправки', true);
            }
            rtRender(); return;
        }

        // GM Actions
        if (action === 'gm-refresh') { await rtLoadGmData(); rtToast('Очередь обновлена'); rtRender(); return; }
        if (action === 'gm-reveal-code') { rtState.revealedCodes[id] = !rtState.revealedCodes[id]; rtRender(); return; }
        if (action === 'gm-copy-code') {
            const c = rtState.gmCodes.find(function(x) { return x.dossierId === id; });
            if (c && c.code && navigator.clipboard) { navigator.clipboard.writeText(c.code); rtToast('Код ' + c.code + ' скопирован!'); }
            return;
        }
        if (action === 'gm-issue-code') {
            const dos = rtGetDossier(id);
            if (!dos) return;
            const newCode = rtGenCode();
            const res = await rtApiCall({ action: 'gm_set_code', gmKey: rtGetGmKey(), dossierId: dos.id, playerName: dos.name, code: newCode });
            if (res && res.ok) {
                await rtLoadGmData();
                rtState.revealedCodes[dos.id] = true;
                if (navigator.clipboard) { try { navigator.clipboard.writeText(newCode); } catch (e) {} }
                rtToast('Выдан и скопирован код для ' + dos.name + ': ' + newCode);
            } else {
                rtToast((res && res.error) || 'Ошибка выдачи кода', true);
            }
            rtRender(); return;
        }
        if (action === 'gm-revoke-code') {
            if (!confirm('Отозвать текущий код доступа этого игрока?')) return;
            const res = await rtApiCall({ action: 'gm_revoke_code', gmKey: rtGetGmKey(), dossierId: id });
            if (res && res.ok) { await rtLoadGmData(); rtToast('Код доступа отозван'); }
            else rtToast((res && res.error) || 'Ошибка', true);
            rtRender(); return;
        }
        if (action === 'gm-approve' || action === 'gm-reject') {
            const req = rtState.gmRequests.find(function(r) { return r.id === id; });
            if (!req) return;
            let gmComment = (rtState.gmCommentDrafts[id] || '').trim();
            if (action === 'gm-reject' && req.isGr75 && !gmComment) {
                gmComment = 'Отказано в доступе к Борту GR-75 (персонаж не находится на планете стоянки судна).';
            }
            let finalCreditsDelta = Number(req.creditsDelta) || 0;
            let finalReferralsDelta = Number(req.referralsDelta) || 0;
            const overrides = {};

            if (action === 'gm-approve' && req.type === 'sell') {
                const drafts = rtState.gmPriceDrafts[id] || {};
                const items = (req.payload && req.payload.items) || [];
                let sum = 0;
                for (let i = 0; i < items.length; i++) {
                    const it = items[i];
                    const key = it.itemId || ('idx_' + i);
                    const rawVal = drafts[key] !== undefined ? drafts[key] : (it.isUnique ? '' : it.sellPrice);
                    if (it.isUnique && String(rawVal).trim() === '') {
                        rtToast('Назначь цену выкупа (₭) для уникального предмета «' + it.name + '» перед одобрением!', true);
                        return;
                    }
                    const price = Math.max(0, parseInt(rawVal, 10) || 0);
                    overrides[key] = price;
                    sum += price;
                }
                finalCreditsDelta = sum;
            }

            rtState.loading = true; rtRender();
            const res = await rtApiCall({
                action: 'gm_resolve_request',
                gmKey: rtGetGmKey(),
                requestId: id,
                status: action === 'gm-approve' ? 'approved' : 'rejected',
                finalCreditsDelta: finalCreditsDelta,
                finalReferralsDelta: finalReferralsDelta,
                gmPriceOverrides: overrides,
                gmComment: gmComment
            });
            rtState.loading = false;
            if (!res || !res.ok) {
                rtToast((res && res.error) || 'Ошибка при обновлении таблицы', true);
                rtRender(); return;
            }
            if (action === 'gm-approve') {
                const applied = rtApplyApprovedRequestToCms(req, finalCreditsDelta, finalReferralsDelta);
                if (!applied.ok) rtToast('В таблице одобрено, но ошибка применения к досье: ' + applied.error, true);
                else if (applied.noCmsChange) {
                    rtToast('✅ Заявка на квест ' + id + ' принята! Статус и ответ сохранены в Google Таблице.');
                } else {
                    rtState.equipDraft = null;
                    rtMarkDirty();
                    rtToast('✅ Одобрено и применено к досье! Нажми «Опубликовать правки» в верхней панели админа.');
                }
            } else {
                rtToast('Заявка ' + id + ' отклонена');
            }
            await rtLoadGmData();
            rtRender(); return;
        }

        if (action === 'gm-save-settings') {
            const urlInp = root.querySelector('#rtSetScriptUrl');
            const keyInp = root.querySelector('#rtSetGmKey');
            const demoCb = root.querySelector('#rtSetDemoCb');
            rtEnsureCmsContainers();
            CMS_DATA.requestsConfig.scriptUrl = urlInp ? urlInp.value.trim() : '';
            try {
                if (keyInp) localStorage.setItem(RT_GM_KEY_STORAGE, keyInp.value.trim());
                if (demoCb) localStorage.setItem(RT_DEMO_MODE_STORAGE, demoCb.checked ? '1' : '0');
            } catch (e) {}
            rtMarkDirty();
            rtToast('Настройки сохранены! Нажми «Опубликовать правки» в админке, чтобы подключить Личный Датапад для всех игроков.');
            await rtLoadGmData();
            rtRender(); return;
        }
        if (action === 'gm-test-conn') {
            const res = await rtApiCall({ action: 'gm_ping', gmKey: rtGetGmKey() });
            if (res && res.ok) rtToast('✅ ' + (res.message || 'Связь работает!'));
            else rtToast('❌ ' + ((res && res.error) || 'Нет связи'), true);
            return;
        }
    }

    async function rtLoadGmData() {
        const res = await rtApiCall({ action: 'gm_list_all', gmKey: rtGetGmKey() });
        if (res && res.ok) {
            rtState.gmCodes = res.codes || [];
            rtState.gmRequests = res.requests || [];
            rtUpdateBadges();
        }
    }

    function rtUpdateBadges() {
        const isAdm = rtIsAdmin();
        const pendingN = isAdm ? rtState.gmRequests.filter(function(r) { return r.status === 'pending'; }).length : 0;
        const gr75N = isAdm ? rtState.gmRequests.filter(function(r) { return r.status === 'pending' && r.isGr75; }).length : 0;

        const fabBadge = document.getElementById('rtFabBadge');
        if (fabBadge) {
            fabBadge.style.display = pendingN > 0 ? 'inline-flex' : 'none';
            fabBadge.textContent = String(pendingN);
        }
        const fabGr75 = document.getElementById('rtFabGr75');
        if (fabGr75) {
            fabGr75.style.display = gr75N > 0 ? 'inline-flex' : 'none';
            fabGr75.textContent = '🛸 GR-75 (' + gr75N + ')';
        }
        const topBadge = document.getElementById('rtAdminTopBadge');
        if (topBadge) {
            topBadge.style.display = pendingN > 0 ? 'inline-flex' : 'none';
            topBadge.textContent = gr75N > 0 ? (pendingN + ' · GR-75') : String(pendingN);
        }
    }

    window.rtQuestBridge = {
        getSession: function() {
            const dos = rtState.playerDossierId ? rtGetDossier(rtState.playerDossierId) : null;
            return {
                loggedIn: Boolean(rtState.playerDossierId && dos),
                authCode: rtState.authCode || '',
                dossierId: rtState.playerDossierId || '',
                dossier: dos,
                companions: dos ? rtGetPlayerCompanions(dos) : [],
                requests: rtState.playerRequests || [],
                isAdmin: rtIsAdmin(),
                isDemo: rtIsDemoMode(),
                scriptConfigured: Boolean(rtGetScriptUrl())
            };
        },
        getPlayerDossiers: function() {
            return rtGetPlayerDossiers();
        },
        loginByCode: async function(code) {
            const clean = String(code || '').trim().toUpperCase();
            if (!clean) return { ok: false, error: 'Введите код доступа.' };
            const res = await rtApiCall({ action: 'auth_player', code: clean });
            if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'Неверный код доступа.' };
            rtState.authCode = clean;
            rtState.playerDossierId = res.dossierId;
            rtState.playerRequests = res.requests || [];
            rtState.equipTargetId = res.dossierId;
            try { sessionStorage.setItem(RT_SESSION_CODE_KEY, clean); } catch (e) {}
            rtUpdateBadges();
            return { ok: true, dossier: rtGetDossier(res.dossierId) };
        },
        submitQuestRequest: async function(questPayload, summaryText) {
            const dos = rtState.playerDossierId ? rtGetDossier(rtState.playerDossierId) : null;
            if (!dos || !rtState.authCode) {
                return { ok: false, error: 'Сессия игрока не активна. Войдите по личному коду.' };
            }
            const res = await rtApiCall({
                action: 'submit_request',
                code: rtState.authCode,
                dossierId: dos.id,
                playerName: dos.name,
                type: 'quest',
                channelLabel: 'Структура квестов',
                summary: summaryText || '',
                currency: 'credits',
                creditsDelta: 0,
                referralsDelta: 0,
                payload: questPayload || {}
            });
            if (!res || !res.ok) {
                return { ok: false, error: (res && res.error) || 'Ошибка отправки заявки' };
            }
            const ref = await rtApiCall({ action: 'get_player_requests', code: rtState.authCode });
            if (ref && ref.ok) rtState.playerRequests = ref.requests || [];
            if (rtIsAdmin()) await rtLoadGmData();
            rtUpdateBadges();
            rtToast('🎯 Заявка на квест отправлена КМ!');
            return { ok: true, request: res.request };
        }
    };

    async function rtAutoRestoreSessionSilent() {
        if (rtState.playerDossierId) return;
        let savedCode = '';
        try { savedCode = sessionStorage.getItem(RT_SESSION_CODE_KEY) || ''; } catch (e) {}
        if (!savedCode) return;
        const res = await rtApiCall({ action: 'auth_player', code: savedCode });
        if (res && res.ok) {
            rtState.authCode = savedCode;
            rtState.playerDossierId = res.dossierId;
            rtState.playerRequests = res.requests || [];
            rtState.equipTargetId = res.dossierId;
            if (typeof currentRoute !== 'undefined' && currentRoute === 'database:quests' && typeof updateQuestsBriefingDom === 'function') {
                updateQuestsBriefingDom();
            }
        }
    }

    window.openRequestsTerminal = async function(preferredMode) {
        rtEnsureCmsContainers();
        rtCachedCatalog = null; // пересобираем актуальный каталог из TRADE_CATALOG_V6
        rtState.open = true;
        if (preferredMode === 'gm' && rtIsAdmin()) {
            rtState.viewMode = 'gm';
            await rtLoadGmData();
        } else {
            rtState.viewMode = 'player';
            if (!rtState.playerDossierId) {
                let savedCode = '';
                try { savedCode = sessionStorage.getItem(RT_SESSION_CODE_KEY) || ''; } catch (e) {}
                if (savedCode) {
                    rtState.authCode = savedCode;
                    const res = await rtApiCall({ action: 'auth_player', code: savedCode });
                    if (res && res.ok) {
                        rtState.playerDossierId = res.dossierId;
                        rtState.playerRequests = res.requests || [];
                        rtState.equipTargetId = res.dossierId;
                    }
                }
            }
            if (rtIsAdmin()) rtLoadGmData().then(rtRender);
        }
        rtRender();
    };

    function rtMountUi() {
        if (!document.getElementById('rtFabBtn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'rtFabBtn';
            btn.className = 'rt-fab';
            btn.innerHTML =
                '<span class="rt-fab-dot"></span>' +
                '<span>📱 Личный Датапад</span>' +
                '<span id="rtFabBadge" class="rt-fab-badge" style="display:none;">0</span>' +
                '<span id="rtFabGr75" class="rt-fab-gr75" style="display:none;">🛸 GR-75</span>';
            btn.addEventListener('click', function() { window.openRequestsTerminal(); });
            document.body.appendChild(btn);
        }
        if (!document.getElementById('rtModalRoot')) {
            const modal = document.createElement('div');
            modal.id = 'rtModalRoot';
            modal.className = 'rt-overlay';
            modal.addEventListener('click', function(e) {
                if (e.target === modal) { rtState.open = false; rtRender(); }
            });
            document.body.appendChild(modal);
        }
        setTimeout(function() { rtAutoRestoreSessionSilent(); }, 350);
        if (rtIsAdmin()) {
            setTimeout(function() { rtLoadGmData(); }, 900);
        }
        if (window.location.hash === '#datapad' || window.location.hash === '#requests') {
            setTimeout(function() { window.openRequestsTerminal(); }, 350);
        }
    }

    window.addEventListener('hashchange', function() {
        if (window.location.hash === '#datapad' || window.location.hash === '#requests') window.openRequestsTerminal();
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', rtMountUi);
    else setTimeout(rtMountUi, 80);
})();
/* === REQUESTS_HUB_RUNTIME_END === */
