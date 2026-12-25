'use strict';

const crypto = require('node:crypto');
const ehGameApi = require('./eh-game-api');
const { buildContextualFollowUp } = require('./support-conversation');
const { createPremiumCode, premiumCodeHash, parsePremiumDuration, formatPremiumDuration, legacyDurationDays } = require('./premium-utils');

const {
  ActionRowBuilder,
  ActivityType,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  ContainerBuilder,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionsBitField,
  SeparatorBuilder,
  TextDisplayBuilder,
  REST,
  Routes,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder
} = require('discord.js');

const textPermission = [
  PermissionsBitField.Flags.ViewChannel,
  PermissionsBitField.Flags.SendMessages,
  PermissionsBitField.Flags.ReadMessageHistory,
  PermissionsBitField.Flags.EmbedLinks
];

const PROFILE_REQUEST_TTL_MS = 15 * 60 * 1000;
const INITIAL_PROFILE_PROMPT_TTL_MS = 24 * 60 * 60 * 1000;
const SUPPORT_LOGIN_LINK_TTL_MS = 10 * 60 * 1000;
const APPY_APPLICATION_URL = 'https://discord.com/channels/1562865721200082955/1563459578148950116';

function startSupportBot({
  token,
  applicationId,
  guildId,
  categoryId = '',
  supportRoleId = '',
  premiumAdminRoleId = '',
  premiumRoleName = 'EH Premium',
  premiumRoleId = '',
  logChannelId = '',
  siteUrl = '',
  db,
  enableAutoReplies = false,
  castGuildUpvote = async () => ({ ok: false, code: 'not_configured' }),
  onStatus = () => {}
}) {
  const state = { status: 'not_configured', username: null, error: null, autoReplies: Boolean(enableAutoReplies) };
  const setState = (patch) => {
    Object.assign(state, patch);
    onStatus({ ...state });
  };

  if (!token || !/^\d{17,22}$/.test(String(guildId || ''))) {
    setState({ status: 'not_configured' });
    return { state, isInGuild: () => false, getGuild: () => null, destroy: async () => {} };
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      // Message content is used only for the configured EH support-ticket guild.
      GatewayIntentBits.MessageContent
    ]
  });

  // Partner-server installations are linked to an EH listing through the owner's
  // website OAuth flow. New installations receive one tidy Components V2 welcome.
  const guildsObservedBeforeReady = new Map();

  function pickWelcomeChannel(guild) {
    const me = guild.members.me || client.user;
    const canWrite = channel => {
      if (!channel || channel.type !== ChannelType.GuildText) return false;
      const permissions = channel.permissionsFor(me);
      return Boolean(permissions?.has([
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages
      ]));
    };
    const channels = [...guild.channels.cache.values()].filter(canWrite)
      .sort((a,b) => a.rawPosition - b.rawPosition);
    const preferred = channels.find(channel => /\b(chat|hauptchat|allgemein|general|community|lobby|talk)\b/i.test(channel.name));
    return preferred || channels[0] || null;
  }

  async function sendGuildWelcome(guild) {
    if (!guild || guild.id === supportGuildId) return;
    if (db.prepare('SELECT guild_id FROM bot_guild_welcomes WHERE guild_id=?').get(guild.id)) return;

    let channel = pickWelcomeChannel(guild);
    if (!channel) {
      try {
        const fetched = await guild.channels.fetch();
        const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
        const channels = [...fetched.values()].filter(ch => {
          if (!ch || ch.type !== ChannelType.GuildText) return false;
          const permissions = ch.permissionsFor(me);
          return Boolean(permissions?.has([
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages
          ]));
        }).sort((a,b) => a.rawPosition - b.rawPosition);
        channel = channels.find(ch => /\b(chat|hauptchat|allgemein|general|community|lobby|talk)\b/i.test(ch.name)) || channels[0] || null;
      } catch (error) {
        console.warn(`[support-bot] Willkommenskanal konnte in ${guild.id} nicht gefunden werden:`, error.message);
      }
    }
    if (!channel) {
      console.info(`[support-bot] Kein geeigneter Schreibkanal für Begrüßung in ${guild.name} (${guild.id})`);
      return;
    }

    const serverDirectoryUrl = baseSiteUrl ? `${baseSiteUrl}/servers` : 'https://ehrp.up.railway.app/servers';
    const submitUrl = baseSiteUrl ? `${baseSiteUrl}/profile/login?next=%2Fsubmit` : 'https://ehrp.up.railway.app/profile/login?next=%2Fsubmit';
    const container = new ContainerBuilder()
      .setAccentColor(0x5D96E8)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          '## 👋 Willkommen bei EH Roleplay!\n' +
          'Finde Community-Server für **Roblox Notruf Hamburg RP** und unterstütze deine Lieblings-Community.\n\n' +
          '**Was ist EH Roleplay?**\n' +
          'Ein unabhängiges Serververzeichnis: Entdecke Server, sieh den öffentlichen Ingame-Status und gib Communitys einen Upvote.\n\n' +
          '**So kann eure Community mitmachen:**\n' +
          '• Server kostenlos auf EH Roleplay eintragen\n' +
          '• Den eigenen EH-Server mit diesem Discord verbinden\n' +
          '• Mit `/upvote` den verknüpften Server unterstützen\n' +
          '• Mit `/eh-server` die Verbindung und Serverdaten ansehen\n\n' +
          'Der Bot liest in diesem Server keine normalen Chatnachrichten. Er reagiert hier auf die vorgesehenen EH-Slash-Commands.'
        )
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Server entdecken').setStyle(ButtonStyle.Link).setURL(serverDirectoryUrl),
          new ButtonBuilder().setLabel('Eigenen Server eintragen').setStyle(ButtonStyle.Link).setURL(submitUrl)
        )
      );

    try {
      const message = await channel.send({
        flags: MessageFlags.IsComponentsV2,
        components: [container],
        allowedMentions: { parse: [] }
      });
      db.prepare('INSERT OR IGNORE INTO bot_guild_welcomes(guild_id,channel_id,message_id) VALUES(?,?,?)')
        .run(guild.id, channel.id, message.id);
      console.info(`[support-bot] EH-Begrüßung in #${channel.name} gesendet (${guild.name})`);
    } catch (error) {
      console.warn(`[support-bot] EH-Begrüßung in ${guild.name} fehlgeschlagen:`, error.message);
    }
  }

  async function handleGuildCreate(guild) {
    try {
      db.prepare(`UPDATE server_discord_integrations SET status='connected',guild_name=?,connected_at=COALESCE(connected_at,CURRENT_TIMESTAMP),last_verified_at=CURRENT_TIMESTAMP,last_error=NULL WHERE guild_id=?`)
        .run(guild.name, guild.id);
      console.info(`[support-bot] In Partner-Discord beigetreten: ${guild.name} (${guild.id})`);
    } catch (error) {
      console.warn('[support-bot] Guild-Integration konnte nicht aktualisiert werden:', error.message);
    }
    await sendGuildWelcome(guild);
    void syncPremiumDiscordRoles();
  }

  client.on(Events.GuildCreate, guild => {
    if (!client.isReady()) {
      guildsObservedBeforeReady.set(guild.id, guild);
      return;
    }
    void handleGuildCreate(guild);
  });

  client.once(Events.ClientReady, async () => {
    // Discord sends the cached guild list during startup as GuildCreate events.
    // Do not broadcast a welcome into every existing partner server after a restart.
    for (const [id, guild] of guildsObservedBeforeReady) {
      const pendingInstall = db.prepare("SELECT server_id FROM server_discord_integrations WHERE guild_id=? AND status='pending'").get(id);
      if (pendingInstall) await handleGuildCreate(guild);
      else db.prepare('INSERT OR IGNORE INTO bot_guild_welcomes(guild_id,channel_id,message_id) VALUES(?,NULL,NULL)').run(id);
    }
    guildsObservedBeforeReady.clear();
  });
  client.on(Events.GuildDelete, guild => {
    if (guild.available === false) return; // Ignore temporary gateway unavailability.
    try {
      db.prepare(`UPDATE server_discord_integrations SET status='disconnected',last_error='Bot wurde aus dem Discord-Server entfernt',last_verified_at=CURRENT_TIMESTAMP WHERE guild_id=?`)
        .run(guild.id);
    } catch (error) {
      console.warn('[support-bot] Guild-Integration konnte nicht getrennt werden:', error.message);
    }
  });

  const replyCooldowns = new Map();
  const ticketConversationContexts = new Map();
  const supportGuildId = String(guildId);
  const configuredCategoryId = String(categoryId || '').trim();
  const configuredSupportRoleId = String(supportRoleId || '').trim();
  const configuredPremiumAdminRoleId = String(premiumAdminRoleId || '').trim();
  const storedBotConfig = db.prepare('SELECT log_channel_id FROM support_bot_config WHERE guild_id=?').get(supportGuildId);
  let activeLogChannelId = String(storedBotConfig?.log_channel_id || logChannelId || '').trim();
  const baseSiteUrl = String(siteUrl || '').replace(/\/$/, '');
  let statusPanelRefreshTimer = null;
  let statusPanelUpdateRunning = false;
  let premiumRoleSyncTimer = null;
  let premiumRoleSyncRunning = false;

  async function probeWebsiteStatus() {
    if (!baseSiteUrl) return { online: false, latencyMs: null, reason: 'SITE_URL ist nicht konfiguriert.', checkedAt: new Date() };
    const startedAt = Date.now();
    try {
      const response = await fetch(`${baseSiteUrl}/health`, {
        headers: { accept: 'application/json', 'user-agent': 'EH-Roleplay-Status/4.0' },
        signal: AbortSignal.timeout(7000)
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) return { online: false, latencyMs, reason: `HTTP ${response.status}`, checkedAt: new Date() };
      const payload = await response.json().catch(() => ({}));
      return { online: payload.status === 'online', latencyMs, reason: payload.status === 'online' ? '' : 'Health-Endpunkt meldet keinen Online-Status.', checkedAt: new Date() };
    } catch (error) {
      return { online: false, latencyMs: Date.now() - startedAt, reason: String(error?.message || error).slice(0, 120), checkedAt: new Date() };
    }
  }

  function buildWebsiteStatusEmbed(probe) {
    const publishedServers = db.prepare("SELECT COUNT(*) AS count FROM servers WHERE status='approved'").get()?.count || 0;
    const openTickets = db.prepare("SELECT COUNT(*) AS count FROM support_tickets WHERE guild_id=? AND status='open'").get(supportGuildId)?.count || 0;
    const embed = new EmbedBuilder()
      .setColor(probe.online ? 0x2f9d79 : 0xd9534f)
      .setTitle('EH Roleplay · Website-Status')
      .setDescription(probe.online
        ? '🟢 **Alle Systeme erreichbar**\nDie EH-Roleplay-Website antwortet normal.'
        : `🔴 **Website aktuell nicht erreichbar**\n${probe.reason || 'Health-Check fehlgeschlagen.'}`)
      .addFields(
        { name: 'Website', value: probe.online ? '🟢 Online' : '🔴 Störung', inline: true },
        { name: 'Antwortzeit', value: probe.latencyMs == null ? '—' : `${probe.latencyMs} ms`, inline: true },
        { name: 'Freigegebene Server', value: String(publishedServers), inline: true },
        { name: 'Offene Support-Tickets', value: String(openTickets), inline: true }
      )
      .setFooter({ text: 'Automatische Aktualisierung jede Minute · EH Roleplay' })
      .setTimestamp(probe.checkedAt || new Date());
    if (baseSiteUrl) embed.setURL(baseSiteUrl);
    return embed;
  }

  async function refreshStoredStatusPanel() {
    if (statusPanelUpdateRunning || !client.isReady()) return;
    statusPanelUpdateRunning = true;
    try {
      const config = db.prepare('SELECT status_panel_channel_id,status_panel_message_id FROM support_bot_config WHERE guild_id=?').get(supportGuildId);
      if (!config?.status_panel_channel_id || !config?.status_panel_message_id) return;
      const channel = await client.channels.fetch(config.status_panel_channel_id).catch(() => null);
      if (!channel || !channel.isTextBased() || !channel.messages) return;
      const panelMessage = await channel.messages.fetch(config.status_panel_message_id).catch(() => null);
      if (!panelMessage) return;
      const probe = await probeWebsiteStatus();
      await panelMessage.edit({ embeds: [buildWebsiteStatusEmbed(probe)] });
    } catch (error) {
      console.warn('[support-bot] Website-Statuspanel konnte nicht aktualisiert werden:', error.message);
    } finally {
      statusPanelUpdateRunning = false;
    }
  }

  async function publishWebsiteStatusPanel(interaction) {
    if (interaction.guildId !== supportGuildId || !interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
      return interaction.reply({ content: 'Nur Server-Administratoren können das Website-Statuspanel einrichten.', ephemeral: true });
    }
    const channel = interaction.options.getChannel('channel') || interaction.channel;
    if (!channel || channel.guildId !== supportGuildId || channel.type !== ChannelType.GuildText) {
      return interaction.reply({ content: 'Bitte wähle einen normalen Textkanal dieses Servers.', ephemeral: true });
    }
    const permissions = channel.permissionsFor(client.user);
    if (!permissions?.has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks])) {
      return interaction.reply({ content: 'Der Bot benötigt im Zielkanal die Rechte „Kanal ansehen“, „Nachrichten senden“ und „Links einbetten“.', ephemeral: true });
    }
    await interaction.deferReply({ ephemeral: true });
    const probe = await probeWebsiteStatus();
    const existing = db.prepare('SELECT status_panel_channel_id,status_panel_message_id FROM support_bot_config WHERE guild_id=?').get(supportGuildId);
    let panelMessage = null;
    if (existing?.status_panel_channel_id === channel.id && existing?.status_panel_message_id) {
      panelMessage = await channel.messages.fetch(existing.status_panel_message_id).catch(() => null);
    }
    if (panelMessage) {
      await panelMessage.edit({ embeds: [buildWebsiteStatusEmbed(probe)] });
    } else {
      panelMessage = await channel.send({ embeds: [buildWebsiteStatusEmbed(probe)] });
    }
    db.prepare("INSERT OR IGNORE INTO support_bot_config(guild_id,log_channel_id,updated_by) VALUES(?, '', ?)").run(supportGuildId, interaction.user.id);
    db.prepare(`UPDATE support_bot_config SET status_panel_channel_id=?,status_panel_message_id=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE guild_id=?`)
      .run(channel.id, panelMessage.id, interaction.user.id, supportGuildId);
    await interaction.editReply(`Website-Statuspanel ist in ${channel} eingerichtet und wird automatisch etwa jede Minute aktualisiert.`);
    void refreshStoredStatusPanel();
  }

  function isPremiumManager(interaction) {
    if (!interaction || interaction.guildId !== supportGuildId) return false;
    if (interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) return true;
    if (!configuredPremiumAdminRoleId) return false;
    const memberRoles = interaction.member?.roles;
    if (memberRoles?.cache?.has(configuredPremiumAdminRoleId)) return true;
    return Array.isArray(memberRoles) && memberRoles.includes(configuredPremiumAdminRoleId);
  }

  function premiumDurationLabel(seconds) {
    return formatPremiumDuration(Number(seconds));
  }

  function premiumPanelRows() {
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('eh_premium_create').setLabel('Code erstellen').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('eh_premium_delete').setLabel('Code löschen').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('eh_premium_list').setLabel('Aktive Code-Liste').setStyle(ButtonStyle.Primary)
    )];
  }

  async function showPremiumPanel(interaction) {
    if (interaction.guildId !== supportGuildId) {
      return interaction.reply({ content: 'Die Premium-Verwaltung ist ausschließlich auf dem EH-Support-Discord verfügbar.', flags: MessageFlags.Ephemeral });
    }
    if (!isPremiumManager(interaction)) {
      return interaction.reply({ content: 'Du benötigst Administratorrechte oder die konfigurierte Premium-Adminrolle, um Premium-Codes zu verwalten.', flags: MessageFlags.Ephemeral });
    }
    const embed = new EmbedBuilder()
      .setColor(0xe5bd63)
      .setTitle('EH Roleplay · Premium-Verwaltung')
      .setDescription('Verwalte Premium-Codes direkt über den Support-Discord. Der vollständige Code wird nur unmittelbar nach der Erstellung angezeigt.\n\n**Code erstellen** – neuen Einmal-Code generieren.\n**Code löschen** – einen noch nicht eingelösten Code sperren.\n**Aktive Code-Liste** – alle verfügbaren, unbenutzten Codes anzeigen.')
      .setFooter({ text: 'Nur Support-Admins · Aktionen werden protokolliert' });
    return interaction.reply({ embeds: [embed], components: premiumPanelRows(), flags: MessageFlags.Ephemeral });
  }


  async function syncPremiumDiscordRoles() {
    if (!client.isReady() || premiumRoleSyncRunning) return;
    premiumRoleSyncRunning = true;
    try {
      // Premium roles belong ONLY to the configured EH support guild.
      // Partner guilds are used for their own /upvote integration and never receive this role.
      const targetGuildId = String(supportGuildId || '');
      if (!/^\d{17,22}$/.test(targetGuildId)) {
        console.warn('[premium-role] DISCORD_SUPPORT_GUILD_ID fehlt oder ist ungültig.');
        return;
      }

      const supportGuild = client.guilds.cache.get(targetGuildId)
        || await client.guilds.fetch(targetGuildId).catch(() => null);
      if (!supportGuild) {
        console.warn(`[premium-role] EH-Support-Discord ${targetGuildId} ist für den Bot nicht erreichbar.`);
        return;
      }

      // Clean up assignments from the old v4.4 behavior in partner guilds.
      // We only remove the EH Premium role previously created/tracked by this bot.
      const legacyAssignments = db.prepare(`
        SELECT a.guild_id,a.user_discord_id,a.server_id,r.role_id
        FROM premium_discord_role_assignments a
        LEFT JOIN premium_discord_guild_roles r ON r.guild_id=a.guild_id
        WHERE a.guild_id<>? AND a.removed_at IS NULL
      `).all(targetGuildId);
      for (const assignment of legacyAssignments) {
        const oldGuild = client.guilds.cache.get(String(assignment.guild_id))
          || await client.guilds.fetch(String(assignment.guild_id)).catch(() => null);
        if (!oldGuild) continue; // Retry later if the bot is invited there again.
        let removed = false;
        if (!assignment.role_id) {
          removed = true;
        } else {
          const oldRole = oldGuild.roles.cache.get(String(assignment.role_id))
            || await oldGuild.roles.fetch(String(assignment.role_id)).catch(() => null);
          const oldMember = await oldGuild.members.fetch(String(assignment.user_discord_id)).catch(() => null);
          if (!oldRole || !oldMember || !oldMember.roles.cache.has(oldRole.id)) {
            removed = true;
          } else {
            try {
              await oldMember.roles.remove(oldRole, 'EH Premium-Rollen werden ab jetzt ausschließlich im EH-Support-Discord vergeben.');
              removed = true;
            } catch (error) {
              console.warn(`[premium-role] Alte Partner-Discord-Rolle konnte nicht entfernt werden (${assignment.guild_id}/${assignment.user_discord_id}):`, error.message);
            }
          }
        }
        if (removed) {
          db.prepare(`UPDATE premium_discord_role_assignments
            SET removed_at=CURRENT_TIMESTAMP,last_error=NULL
            WHERE guild_id=? AND user_discord_id=? AND server_id=? AND removed_at IS NULL`)
            .run(String(assignment.guild_id), String(assignment.user_discord_id), Number(assignment.server_id));
        }
      }

      // An active Premium entitlement on ANY server owned by the account grants
      // one role to that account in the EH support guild.
      const premiumOwners = db.prepare(`
        SELECT DISTINCT u.discord_id AS user_discord_id, s.id AS server_id, s.name AS server_name
        FROM users u
        JOIN servers s ON s.owner_user_id=u.id
        JOIN server_premium sp ON sp.server_id=s.id
        WHERE u.discord_id IS NOT NULL AND u.discord_id<>''
          AND (sp.expires_at IS NULL OR sp.expires_at > unixepoch())
      `).all();
      const activeUsers = new Map();
      for (const row of premiumOwners) {
        const id = String(row.user_discord_id);
        if (!activeUsers.has(id)) activeUsers.set(id, []);
        activeUsers.get(id).push({ serverId: Number(row.server_id), serverName: String(row.server_name || 'EH-Server') });
      }

      const botMember = supportGuild.members.me || await supportGuild.members.fetchMe().catch(() => null);
      if (!botMember?.permissions?.has(PermissionsBitField.Flags.ManageRoles)) {
        console.warn(`[premium-role] Dem Bot fehlt MANAGE_ROLES im EH-Support-Discord (${supportGuild.id}).`);
        return;
      }

      let roleState = db.prepare('SELECT role_id FROM premium_discord_guild_roles WHERE guild_id=?').get(targetGuildId);
      const configuredRoleId = String(premiumRoleId || '').trim();
      let role = configuredRoleId
        ? (supportGuild.roles.cache.get(configuredRoleId) || await supportGuild.roles.fetch(configuredRoleId).catch(() => null))
        : (roleState ? (supportGuild.roles.cache.get(roleState.role_id) || await supportGuild.roles.fetch(roleState.role_id).catch(() => null)) : null);

      // Reuse a manually pre-created EH Premium role with the configured name where possible.
      if (!role && !configuredRoleId) {
        role = supportGuild.roles.cache.find(item => item.name === String(premiumRoleName || 'EH Premium') && !item.managed) || null;
      }
      if (!role && (activeUsers.size > 0 || roleState || configuredRoleId)) {
        try {
          role = await supportGuild.roles.create({
            name: String(premiumRoleName || 'EH Premium').slice(0, 90),
            color: 0xD6B05A,
            hoist: true,
            mentionable: false,
            permissions: [],
            reason: 'Automatische EH Roleplay Premium-Rolle im Support-Discord'
          });
        } catch (error) {
          console.warn(`[premium-role] EH Premium-Rolle konnte im Support-Discord nicht erstellt werden:`, error.message);
          return;
        }
      }
      if (role) {
        db.prepare(`INSERT INTO premium_discord_guild_roles(guild_id,role_id,updated_at)
          VALUES(?,?,CURRENT_TIMESTAMP)
          ON CONFLICT(guild_id) DO UPDATE SET role_id=excluded.role_id,updated_at=CURRENT_TIMESTAMP`)
          .run(targetGuildId, role.id);
        if (role.position >= botMember.roles.highest.position) {
          console.warn(`[premium-role] Die Rolle ${role.name} muss im EH-Support-Discord unterhalb der höchsten Bot-Rolle einsortiert werden.`);
          return;
        }
      }

      const activeAssignments = db.prepare(`SELECT user_discord_id,server_id FROM premium_discord_role_assignments
        WHERE guild_id=? AND removed_at IS NULL`).all(targetGuildId);
      const activeUserIds = new Set(activeUsers.keys());

      // Remove the role from users whose Premium entitlement has expired or been revoked.
      for (const assignment of activeAssignments) {
        if (activeUserIds.has(String(assignment.user_discord_id))) continue;
        let removed = !role;
        const member = await supportGuild.members.fetch(String(assignment.user_discord_id)).catch(() => null);
        if (!member) removed = true;
        else if (role && !member.roles.cache.has(role.id)) removed = true;
        else if (member && role) {
          try {
            await member.roles.remove(role, 'EH Roleplay Premium ist abgelaufen oder wurde widerrufen.');
            removed = true;
          } catch (error) {
            console.warn(`[premium-role] EH Premium-Rolle konnte ${assignment.user_discord_id} im Support-Discord nicht entfernt werden:`, error.message);
          }
        }
        if (removed) {
          db.prepare(`UPDATE premium_discord_role_assignments SET removed_at=CURRENT_TIMESTAMP,last_error=NULL
            WHERE guild_id=? AND user_discord_id=? AND server_id=? AND removed_at IS NULL`)
            .run(targetGuildId, String(assignment.user_discord_id), Number(assignment.server_id));
        }
      }

      if (!role || activeUsers.size === 0) return;
      for (const [discordId, ownedPremiumServers] of activeUsers) {
        const member = await supportGuild.members.fetch(discordId).catch(() => null);
        if (!member) {
          console.info(`[premium-role] Premium-Nutzer ${discordId} ist nicht im EH-Support-Discord; Rolle wird beim nächsten Abgleich erneut versucht.`);
          continue;
        }
        try {
          if (!member.roles.cache.has(role.id)) {
            await member.roles.add(role, 'Aktives EH Roleplay Premium für mindestens einen eigenen Server.');
          }
          // Keep an assignment record for every active Premium server. The Discord role itself is per user.
          for (const server of ownedPremiumServers) {
            db.prepare(`INSERT INTO premium_discord_role_assignments(guild_id,user_discord_id,server_id,assigned_at,removed_at,last_error)
              VALUES(?,?,?,CURRENT_TIMESTAMP,NULL,NULL)
              ON CONFLICT(guild_id,user_discord_id,server_id) DO UPDATE SET assigned_at=COALESCE(premium_discord_role_assignments.assigned_at,CURRENT_TIMESTAMP),removed_at=NULL,last_error=NULL`)
              .run(targetGuildId, discordId, server.serverId);
          }
        } catch (error) {
          console.warn(`[premium-role] EH Premium-Rolle konnte ${discordId} im Support-Discord nicht vergeben werden:`, error.message);
          for (const server of ownedPremiumServers) {
            db.prepare(`INSERT INTO premium_discord_role_assignments(guild_id,user_discord_id,server_id,assigned_at,removed_at,last_error)
              VALUES(?,?,?,CURRENT_TIMESTAMP,NULL,?)
              ON CONFLICT(guild_id,user_discord_id,server_id) DO UPDATE SET last_error=excluded.last_error`)
              .run(targetGuildId, discordId, server.serverId, String(error.message || error).slice(0, 250));
          }
        }
      }
    } catch (error) {
      console.warn('[premium-role] Synchronisierung im EH-Support-Discord fehlgeschlagen:', error.message);
    } finally {
      premiumRoleSyncRunning = false;
    }
  }

  async function showPremiumDeleteSelect(interaction) {
    if (interaction.guildId !== supportGuildId || !isPremiumManager(interaction)) {
      return interaction.reply({ content: 'Keine Berechtigung für die Premium-Verwaltung.', flags: MessageFlags.Ephemeral });
    }
    const rows = db.prepare(`SELECT id,code_suffix,duration_seconds,created_at FROM premium_codes
      WHERE redeemed_at IS NULL AND revoked_at IS NULL ORDER BY id DESC LIMIT 25`).all();
    if (!rows.length) return interaction.reply({ content: 'Es gibt aktuell keine unbenutzten Premium-Codes zum Löschen.', flags: MessageFlags.Ephemeral });
    const menu = new StringSelectMenuBuilder()
      .setCustomId('eh_premium_delete_select')
      .setPlaceholder('Premium-Code zum Löschen auswählen')
      .setMinValues(1).setMaxValues(1)
      .addOptions(rows.map(row => ({
        label: `••••-${row.code_suffix} · ${premiumDurationLabel(row.duration_seconds)}`.slice(0, 100),
        description: `Erstellt: ${String(row.created_at).slice(0, 60)}`,
        value: String(row.id)
      })));
    return interaction.reply({
      content: rows.length === 25 ? 'Wähle einen Code aus. Es werden höchstens 25 der neuesten aktiven Codes angezeigt.' : 'Wähle den Premium-Code aus, den du sperren möchtest.',
      components: [new ActionRowBuilder().addComponents(menu)],
      flags: MessageFlags.Ephemeral
    });
  }

  async function showActivePremiumCodes(interaction) {
    if (interaction.guildId !== supportGuildId || !isPremiumManager(interaction)) {
      return interaction.reply({ content: 'Keine Berechtigung für die Premium-Verwaltung.', flags: MessageFlags.Ephemeral });
    }
    const rows = db.prepare(`SELECT id,code_suffix,duration_seconds,created_by,created_at FROM premium_codes
      WHERE redeemed_at IS NULL AND revoked_at IS NULL ORDER BY id DESC LIMIT 25`).all();
    const total = db.prepare(`SELECT COUNT(*) AS count FROM premium_codes WHERE redeemed_at IS NULL AND revoked_at IS NULL`).get()?.count || 0;
    const embed = new EmbedBuilder().setColor(0xe5bd63).setTitle('EH Roleplay · Aktive Premium-Codes');
    if (!rows.length) embed.setDescription('Aktuell gibt es keine unbenutzten Premium-Codes.');
    else embed.setDescription(rows.map(row => { const creator = /^\d{17,22}$/.test(String(row.created_by)) ? `<@${row.created_by}>` : String(row.created_by || 'Unbekannt'); return `• **••••-${row.code_suffix}** · ${premiumDurationLabel(row.duration_seconds)}\n  Erstellt von ${creator} · ${String(row.created_at).slice(0, 16)}`; }).join('\n'));
    embed.setFooter({ text: `${total} aktive, noch nicht eingelöste Codes · Vollständige Codes werden aus Sicherheitsgründen nicht erneut angezeigt.` });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  async function openPremiumCreateModal(interaction) {
    if (interaction.guildId !== supportGuildId || !isPremiumManager(interaction)) {
      return interaction.reply({ content: 'Keine Berechtigung für die Premium-Verwaltung.', flags: MessageFlags.Ephemeral });
    }
    const modal = new ModalBuilder().setCustomId('eh_premium_create_modal').setTitle('Premium-Code erstellen');
    const durationInput = new TextInputBuilder()
      .setCustomId('duration_value')
      .setLabel('Laufzeit (z. B. 1h, 1d, 3d, 14d, perma)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('z. B. 7d oder 1h')
      .setRequired(true)
      .setMaxLength(12);
    modal.addComponents(new ActionRowBuilder().addComponents(durationInput));
    return interaction.showModal(modal);
  }

  async function createPremiumCodeFromModal(interaction) {
    if (interaction.guildId !== supportGuildId || !isPremiumManager(interaction)) {
      return interaction.reply({ content: 'Keine Berechtigung für die Premium-Verwaltung.', flags: MessageFlags.Ephemeral });
    }
    const duration = parsePremiumDuration(interaction.fields.getTextInputValue('duration_value'));
    if (!duration) {
      return interaction.reply({ content: 'Ungültige Laufzeit. Beispiele: 1h, 3h, 6h, 12h, 1d, 3d, 7d, 10d, 14d, 30d, 90d, 365d oder perma. Maximal 365 Tage.', flags: MessageFlags.Ephemeral });
    }
    const durationDays = legacyDurationDays(duration.seconds);
    const code = createPremiumCode();
    const normalized = code.replace(/[^A-Z0-9]/g, '');
    const suffix = normalized.slice(-4);
    const actor = `${interaction.user.id}`;
    const result = db.prepare('INSERT INTO premium_codes(code_hash,code_suffix,duration_days,duration_seconds,created_by) VALUES(?,?,?,?,?)')
      .run(premiumCodeHash(code), suffix, durationDays, duration.seconds, actor);
    db.prepare(`INSERT INTO premium_code_discord_audit(action,code_id,code_suffix,actor_id,actor_tag)
      VALUES('created',?,?,?,?)`).run(Number(result.lastInsertRowid), suffix, interaction.user.id, interaction.user.tag);
    const embed = new EmbedBuilder()
      .setColor(0x2f9d79)
      .setTitle('Premium-Code erstellt')
      .setDescription(`**${code}**\n\nGültigkeit: **${duration.label}**\n\nKopiere den Code jetzt. Er wird vollständig nur einmal angezeigt und kann anschließend im Premium Hub eingelöst werden.`)
      .setFooter({ text: `Erstellt von ${interaction.user.tag} · Code-ID ${result.lastInsertRowid}` });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  async function revokeSelectedPremiumCode(interaction) {
    if (interaction.guildId !== supportGuildId || !isPremiumManager(interaction)) {
      return interaction.reply({ content: 'Keine Berechtigung für die Premium-Verwaltung.', flags: MessageFlags.Ephemeral });
    }
    const id = Number(interaction.values?.[0]);
    if (!Number.isSafeInteger(id) || id <= 0) return interaction.update({ content: 'Ungültige Code-Auswahl.', components: [] });
    const row = db.prepare(`SELECT id,code_suffix,duration_seconds FROM premium_codes
      WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL`).get(id);
    if (!row) return interaction.update({ content: 'Dieser Code ist nicht mehr aktiv oder wurde bereits eingelöst.', components: [] });
    const changed = db.prepare(`UPDATE premium_codes SET revoked_at=CURRENT_TIMESTAMP
      WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL`).run(id);
    if (!changed.changes) return interaction.update({ content: 'Der Code konnte nicht gelöscht werden, da er inzwischen verwendet oder gesperrt wurde.', components: [] });
    db.prepare(`INSERT INTO premium_code_discord_audit(action,code_id,code_suffix,actor_id,actor_tag)
      VALUES('revoked',?,?,?,?)`).run(id, row.code_suffix, interaction.user.id, interaction.user.tag);
    return interaction.update({ content: `Premium-Code **••••-${row.code_suffix}** wurde gesperrt und kann nicht mehr eingelöst werden.`, embeds: [], components: [] });
  }

  function safeChannelSlug(value) {
    return String(value || 'member')
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-').replace(/^-|-$/g, '')
      .slice(0, 25) || 'member';
  }

  function isExpired(value) {
    const timestamp = Date.parse(value || '');
    return !Number.isFinite(timestamp) || timestamp <= Date.now();
  }

  function getLatestConsentRequest(ticketId) {
    return db.prepare('SELECT * FROM support_profile_access_requests WHERE ticket_id=? ORDER BY id DESC LIMIT 1').get(ticketId) || null;
  }

  function makeTicketEmbed(ticket) {
    const assigned = ticket.claimed_by ? `<@${ticket.claimed_by}>` : 'Wartet auf Teammitglied';
    return new EmbedBuilder()
      .setColor(ticket.status === 'closed' ? 0x7d8798 : ticket.claimed_by ? 0x2f9d79 : 0x5865f2)
      .setTitle(`EH Support · Ticket #${ticket.id}`)
      .setDescription(ticket.status === 'closed'
        ? `Geschlossen von <@${ticket.closed_by || '0'}>. Das Transkript wird archiviert.`
        : 'Willkommen beim EH Roleplay Support.\nSchreib dein Anliegen direkt hier hinein. Ein Screenshot oder eine genaue Fehlermeldung hilft uns.')
      .addFields(
        { name: 'Status', value: ticket.status === 'closed' ? 'Geschlossen' : 'Offen', inline: true },
        { name: 'Zuständig', value: assigned, inline: true }
      )
      .setFooter({ text: 'EH Roleplay Support' });
  }

  function makeConsentEmbed(request) {
    if (!request) return null;
    const pending = request.status === 'pending' && !isExpired(request.expires_at);
    const approved = request.status === 'approved' && !isExpired(request.expires_at);
    const embed = new EmbedBuilder();
    if (pending) {
      embed.setColor(0x5865f2)
        .setTitle('Optionale Profilfreigabe')
        .setDescription('Darf der EH-Support-Bot deine EH-Profil- und Serverdaten für persönliche Antworten nutzen?\n\n**Gelesen:** Profilname, Erstellungsdatum, eigene Server und öffentliche Statistiken.\n**Nicht gelesen:** Passwörter, E-Mail, Discord-Tokens oder private Nachrichten.\n\nDie Freigabe gilt nur für dieses Ticket. Allgemeine Hilfe funktioniert auch ohne Zustimmung.');
    } else if (approved) {
      embed.setColor(0x2f9d79)
        .setTitle('Profilfreigabe aktiv')
        .setDescription(request.staff_discord_id === 'pending-claim'
          ? 'Deine Zustimmung ist gespeichert. Sie wird beim Claim an das zuständige Teammitglied gebunden.'
          : `Freigegeben für <@${request.staff_discord_id}>. Der Zugriff ist lesend, wird protokolliert und endet spätestens nach 15 Minuten.`);
    } else {
      const labels = {
        denied: ['0x7d8798', 'Profilfreigabe abgelehnt', 'Allgemeiner Support bleibt verfügbar. Es werden keine persönlichen Kontodaten für Antworten geladen.'],
        revoked: ['0x7d8798', 'Profilfreigabe widerrufen', 'Der Zugriff ist beendet. Für eine erneute Freigabe muss das Team neu anfragen.'],
        expired: ['0x7d8798', 'Profilfreigabe abgelaufen', 'Der Zugriff ist nicht mehr aktiv. Das Team kann bei Bedarf erneut fragen.']
      };
      const [color, title, description] = labels[request.status] || ['0x7d8798', 'Keine aktive Profilfreigabe', 'Persönliche Kontodaten werden nicht geladen.'];
      embed.setColor(Number(color)).setTitle(title).setDescription(description);
    }
    return embed;
  }

  function makeTicketEmbeds(ticket, request = undefined) {
    const latest = request === undefined ? getLatestConsentRequest(ticket.id) : request;
    const embeds = [makeTicketEmbed(ticket)];
    const consent = makeConsentEmbed(latest);
    if (consent) embeds.push(consent);
    return embeds;
  }

  function makeTicketControls(ticket, request = undefined) {
    if (ticket.status !== 'open') {
      return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('eh_ticket_closed').setLabel('Ticket geschlossen').setStyle(ButtonStyle.Secondary).setDisabled(true)
      )];
    }

    const latest = request === undefined ? getLatestConsentRequest(ticket.id) : request;
    const rows = [];
    const primary = new ActionRowBuilder();
    primary.addComponents(new ButtonBuilder()
      .setCustomId(ticket.claimed_by ? 'eh_ticket_unclaim' : 'eh_ticket_claim')
      .setLabel(ticket.claimed_by ? 'Claim freigeben' : 'Ticket claimen')
      .setStyle(ticket.claimed_by ? ButtonStyle.Secondary : ButtonStyle.Primary));

    const activeGrant = Boolean(latest && latest.status === 'approved' && !isExpired(latest.expires_at) && latest.staff_discord_id === ticket.claimed_by);
    const waitingForConsent = Boolean(latest && latest.status === 'pending' && !isExpired(latest.expires_at));
    if (ticket.claimed_by && activeGrant) {
      primary.addComponents(
        new ButtonBuilder().setCustomId('eh_profile_view').setLabel('Profil ansehen').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('eh_support_login_link').setLabel('Support-Link').setStyle(ButtonStyle.Secondary)
      );
    } else if (ticket.claimed_by && !waitingForConsent) {
      primary.addComponents(new ButtonBuilder().setCustomId('eh_profile_request').setLabel('Zugriff anfragen').setStyle(ButtonStyle.Secondary));
    }
    primary.addComponents(new ButtonBuilder().setCustomId('eh_ticket_close').setLabel('Schließen').setStyle(ButtonStyle.Danger));
    rows.push(primary);

    if (latest && latest.status === 'pending' && !isExpired(latest.expires_at)) {
      const idPrefix = latest.staff_discord_id === 'pending-claim' ? 'eh_initial_profile' : 'eh_profile';
      rows.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${idPrefix}_approve:${latest.id}`).setLabel('Profilfreigabe erlauben').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`${idPrefix}_deny:${latest.id}`).setLabel('Ablehnen').setStyle(ButtonStyle.Secondary)
      ));
    } else if (latest && latest.status === 'approved' && !isExpired(latest.expires_at)) {
      rows.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`eh_profile_revoke:${latest.id}`).setLabel('Freigabe widerrufen').setStyle(ButtonStyle.Danger)
      ));
    }
    return rows;
  }

  async function getTicketByChannel(channelId) {
    return db.prepare("SELECT * FROM support_tickets WHERE guild_id=? AND channel_id=? AND status='open'")
      .get(supportGuildId, channelId);
  }

  async function getGuildMember(guild, userId) {
    return guild.members.fetch(userId).catch(() => null);
  }

  function isSupportStaff(member) {
    if (!member) return false;
    return member.permissions.has(PermissionsBitField.Flags.ManageChannels) ||
      Boolean(configuredSupportRoleId && member.roles.cache.has(configuredSupportRoleId));
  }

  async function sendTicketLog(guild, ticket, action, actor, extra = '', transcript = null) {
    if (!activeLogChannelId) return null;
    try {
      const logChannel = await guild.channels.fetch(activeLogChannelId);
      if (!logChannel || !logChannel.isTextBased()) return null;
      const embed = new EmbedBuilder()
        .setColor(action === 'geschlossen' ? 0x7d8798 : 0x5865f2)
        .setTitle(`Support-Ticket ${action}`)
        .addFields(
          { name: 'Ticket', value: `#${ticket.id}`, inline: true },
          { name: 'Nutzer', value: `<@${ticket.user_id}>`, inline: true },
          { name: 'Bearbeitet von', value: actor ? `<@${actor.id}>` : 'Unbekannt', inline: true }
        )
        .setTimestamp();
      if (ticket.channel_id) embed.addFields({ name: 'Kanal', value: `<#${ticket.channel_id}>`, inline: true });
      if (extra) embed.addFields({ name: 'Details', value: String(extra).slice(0, 900) });
      const files = transcript ? [new AttachmentBuilder(Buffer.from(transcript.text, 'utf8'), { name: transcript.filename })] : [];
      return await logChannel.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
    } catch (error) {
      console.warn('[support-bot] Ticket-Log konnte nicht gesendet werden:', error.message);
      return null;
    }
  }

  async function buildTicketTranscript(channel, ticket) {
    const collected = [];
    let before;
    // Fetch up to 5,000 messages in chronological archive order.
    for (let page = 0; page < 50; page += 1) {
      const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
      if (!batch.size) break;
      collected.push(...batch.values());
      before = batch.last()?.id;
      if (batch.size < 100 || !before) break;
    }
    collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

    const lines = [
      'EH ROLEPLAY SUPPORT · TICKET-TRANSKRIPT',
      `Ticket: #${ticket.id}`,
      `Ticket-Kanal: #${channel.name} (${channel.id})`,
      `Nutzer-Discord-ID: ${ticket.user_id}`,
      `Erstellt: ${ticket.created_at || 'Unbekannt'}`,
      `Exportiert: ${new Date().toISOString()}`,
      `Nachrichten: ${collected.length}`,
      '-'.repeat(72),
      ''
    ];

    for (const message of collected) {
      const author = message.author?.tag || message.author?.username || 'Unbekannt';
      const timestamp = new Date(message.createdTimestamp).toISOString();
      const body = String(message.content || '').trim();
      const block = [`[${timestamp}] ${author}${message.author?.bot ? ' [BOT]' : ''}`, body || '(Kein Textinhalt)'];
      for (const attachment of message.attachments?.values?.() || []) {
        block.push(`Anhang: ${attachment.name || 'Datei'} — ${attachment.url}`);
      }
      for (const embed of message.embeds || []) {
        const parts = [embed.title, embed.description].filter(Boolean);
        if (parts.length) block.push(`Embed: ${parts.join(' — ')}`);
        for (const field of embed.fields || []) block.push(`${field.name}: ${field.value}`);
      }
      lines.push(block.join(String.fromCharCode(10)), '', '-'.repeat(72), '');
    }

    let text = lines.join(String.fromCharCode(10));
    const maxChars = 1_700_000;
    if (text.length > maxChars) {
      text = '[Ältere Nachrichten wurden gekürzt; das Archiv enthält die neuesten Nachrichten.]' + String.fromCharCode(10).repeat(2) + text.slice(-maxChars);
    }
    const filename = `EH-Roleplay-Ticket-${ticket.id}-Transkript.txt`;
    return { text, filename, messageCount: collected.length };
  }

  async function archiveClosedTicket(guild, channel, ticket, actor) {
    const transcript = await buildTicketTranscript(channel, ticket);
    db.prepare(`INSERT INTO support_ticket_transcripts
      (ticket_id,guild_id,channel_id,user_id,transcript_text,message_count,filename)
      VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(ticket_id) DO UPDATE SET transcript_text=excluded.transcript_text,
        message_count=excluded.message_count,filename=excluded.filename,created_at=CURRENT_TIMESTAMP`)
      .run(ticket.id, ticket.guild_id, ticket.channel_id, ticket.user_id, transcript.text, transcript.messageCount, transcript.filename);

    let dmSent = false;
    let dmError = '';
    try {
      const ticketUser = await client.users.fetch(ticket.user_id);
      await ticketUser.send({
        content: `Dein EH-Roleplay-Supportticket **#${ticket.id}** wurde geschlossen.

Danke, dass du den Support genutzt hast! Das Transkript des Gesprächs findest du im Anhang. Falls dein Anliegen noch offen ist, kannst du jederzeit ein neues Ticket erstellen.`,
        files: [new AttachmentBuilder(Buffer.from(transcript.text, 'utf8'), { name: transcript.filename })],
        allowedMentions: { parse: [] }
      });
      dmSent = true;
    } catch (error) {
      dmError = String(error?.message || 'DM konnte nicht zugestellt werden.').slice(0, 300);
      console.warn(`[support-bot] Abschluss-DM für Ticket #${ticket.id} fehlgeschlagen:`, dmError);
    }
    db.prepare('UPDATE support_ticket_transcripts SET dm_sent=?,dm_error=? WHERE ticket_id=?')
      .run(dmSent ? 1 : 0, dmError || null, ticket.id);

    const logMessage = await sendTicketLog(
      guild,
      ticket,
      'geschlossen',
      actor,
      `Transkript archiviert (${transcript.messageCount} Nachrichten); Abschluss-DM ${dmSent ? 'gesendet' : 'nicht zugestellt'}`,
      transcript
    );
    if (logMessage?.id) {
      db.prepare('UPDATE support_ticket_transcripts SET log_message_id=? WHERE ticket_id=?').run(logMessage.id, ticket.id);
    }
    return { ...transcript, dmSent, dmError };
  }

  async function createTicket(interaction) {
    if (interaction.guildId !== supportGuildId || !interaction.guild) {
      return interaction.reply({ content: 'Tickets können nur im EH-Roleplay-Supportserver erstellt werden.', ephemeral: true });
    }

    const existing = db.prepare(
      "SELECT id, channel_id, status FROM support_tickets WHERE guild_id=? AND user_id=? AND status IN ('open','creating') ORDER BY id DESC LIMIT 1"
    ).get(supportGuildId, interaction.user.id);

    if (existing?.status === 'creating') {
      return interaction.reply({ content: 'Dein Ticket wird gerade erstellt. Bitte warte einen Moment.', ephemeral: true });
    }
    if (existing?.channel_id) {
      const existingChannel = await interaction.guild.channels.fetch(existing.channel_id).catch(() => null);
      if (existingChannel) {
        return interaction.reply({ content: `Du hast bereits ein offenes Ticket: ${existingChannel}`, ephemeral: true });
      }
      db.prepare("UPDATE support_tickets SET status='closed',closed_at=CURRENT_TIMESTAMP,closed_by='system' WHERE id=?").run(existing.id);
    }

    await interaction.deferReply({ ephemeral: true });
    const inserted = db.prepare(
      "INSERT INTO support_tickets(guild_id,user_id,username,status) VALUES(?,?,?,'creating')"
    ).run(supportGuildId, interaction.user.id, interaction.user.username);
    const ticketId = Number(inserted.lastInsertRowid);

    try {
      const fetchedStaffRole = configuredSupportRoleId
        ? await interaction.guild.roles.fetch(configuredSupportRoleId).catch(() => null)
        : null;
      const staffRole = fetchedStaffRole?.id || null;
      const overwrites = [
        { id: interaction.guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        { id: interaction.user.id, allow: [...textPermission, PermissionsBitField.Flags.AttachFiles] },
        { id: client.user.id, allow: [...textPermission, PermissionsBitField.Flags.ManageChannels] }
      ];
      if (staffRole) {
        overwrites.push({ id: staffRole, allow: [...textPermission, PermissionsBitField.Flags.AttachFiles] });
      }

      const fetchedParent = configuredCategoryId
        ? await interaction.guild.channels.fetch(configuredCategoryId).catch(() => null)
        : null;
      const parent = fetchedParent?.type === ChannelType.GuildCategory ? fetchedParent.id : undefined;
      const ticketChannel = await interaction.guild.channels.create({
        name: `ticket-${safeChannelSlug(interaction.user.username)}-${String(ticketId).padStart(4, '0')}`.slice(0, 90),
        type: ChannelType.GuildText,
        ...(parent ? { parent } : {}),
        topic: `EH Roleplay Support · Ticket #${ticketId} · User ${interaction.user.id}`,
        permissionOverwrites: overwrites,
        reason: `EH Roleplay Support-Ticket #${ticketId}`
      });

      db.prepare("UPDATE support_tickets SET channel_id=?,status='open' WHERE id=?").run(ticketChannel.id, ticketId);
      const ticket = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(ticketId);
      const linkedProfile = db.prepare('SELECT id FROM users WHERE discord_id=?').get(interaction.user.id);
      if (linkedProfile) {
        const initialExpiry = new Date(Date.now() + INITIAL_PROFILE_PROMPT_TTL_MS).toISOString();
        db.prepare(`INSERT INTO support_profile_access_requests
          (ticket_id,guild_id,channel_id,owner_discord_id,staff_discord_id,status,expires_at)
          VALUES(?,?,?,?,?,'pending',?)`).run(
            ticketId, supportGuildId, ticketChannel.id, interaction.user.id, 'pending-claim', initialExpiry
          );
      }

      // One compact message replaces the former ticket card, greeting, consent essay and account dump.
      const consent = getLatestConsentRequest(ticketId);
      await ticketChannel.send({
        content: staffRole ? `<@${interaction.user.id}> <@&${staffRole}>` : `<@${interaction.user.id}>`,
        embeds: makeTicketEmbeds(ticket, consent),
        components: makeTicketControls(ticket, consent),
        allowedMentions: { users: [interaction.user.id], roles: staffRole ? [staffRole] : [] }
      });

      await interaction.editReply({ content: `Dein Ticket wurde erstellt: ${ticketChannel}` });
      await sendTicketLog(interaction.guild, ticket, 'erstellt', interaction.user);
    } catch (error) {
      db.prepare("UPDATE support_tickets SET status='failed',closed_at=CURRENT_TIMESTAMP,closed_by='system' WHERE id=?").run(ticketId);
      console.error('[support-bot] Ticket konnte nicht erstellt werden:', error);
      await interaction.editReply({ content: 'Das Ticket konnte nicht erstellt werden. Bitte prüfe die Bot-Berechtigungen oder versuche es später erneut.' }).catch(() => {});
    }
  }

  async function claimTicket(interaction, release = false) {
    if (!interaction.guild || interaction.guildId !== supportGuildId || !interaction.channel) {
      return interaction.reply({ content: 'Diese Aktion ist nur in einem EH-Support-Ticket möglich.', ephemeral: true });
    }
    const ticket = await getTicketByChannel(interaction.channel.id);
    if (!ticket) return interaction.reply({ content: 'Dieses Ticket ist nicht mehr offen.', ephemeral: true });
    const member = await getGuildMember(interaction.guild, interaction.user.id);
    if (!isSupportStaff(member)) return interaction.reply({ content: 'Nur das Support-Team kann Tickets übernehmen.', ephemeral: true });

    if (release) {
      if (!ticket.claimed_by) return interaction.reply({ content: 'Dieses Ticket ist aktuell nicht geclaimt.', ephemeral: true });
      if (ticket.claimed_by !== interaction.user.id && !member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
        return interaction.reply({ content: `Dieses Ticket wurde bereits von <@${ticket.claimed_by}> übernommen. Nur diese Person oder ein Team-Administrator kann den Claim freigeben.`, ephemeral: true });
      }
      db.prepare("UPDATE support_tickets SET claimed_by=NULL,claimed_at=NULL WHERE id=?").run(ticket.id);
      db.prepare("UPDATE support_profile_access_requests SET status='revoked',responded_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND status IN ('pending','approved')").run(ticket.id);
      db.prepare("UPDATE support_impersonation_links SET revoked_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND used_at IS NULL AND revoked_at IS NULL").run(ticket.id);
    } else {
      if (ticket.claimed_by && ticket.claimed_by !== interaction.user.id) {
        if (!member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
          return interaction.reply({ content: `Dieses Ticket wird bereits von <@${ticket.claimed_by}> bearbeitet.`, ephemeral: true });
        }
        db.prepare("UPDATE support_profile_access_requests SET status='revoked',responded_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND status IN ('pending','approved')").run(ticket.id);
        db.prepare("UPDATE support_impersonation_links SET revoked_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND used_at IS NULL AND revoked_at IS NULL").run(ticket.id);
      }
      db.prepare("UPDATE support_tickets SET claimed_by=?,claimed_at=CURRENT_TIMESTAMP WHERE id=?").run(interaction.user.id, ticket.id);
      // Initial consent is bound to the first assigned supporter. If approved before the claim,
      // the 15-minute read-only window starts now; if still pending, the user can decide later.
      db.prepare(`UPDATE support_profile_access_requests
        SET staff_discord_id=?, expires_at=CASE WHEN status='approved' THEN ? ELSE expires_at END
        WHERE ticket_id=? AND staff_discord_id='pending-claim' AND status IN ('pending','approved') AND expires_at>?`)
        .run(interaction.user.id, new Date(Date.now() + PROFILE_REQUEST_TTL_MS).toISOString(), ticket.id, new Date().toISOString());
    }

    const updated = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(ticket.id);
    const latestConsent = getLatestConsentRequest(updated.id);
    await interaction.update({ embeds: makeTicketEmbeds(updated, latestConsent), components: makeTicketControls(updated, latestConsent) });
    await sendTicketLog(interaction.guild, updated, release ? 'Claim freigegeben' : 'geclaimt', interaction.user);
  }

  async function closeTicket(interaction) {
    if (interaction.guildId !== supportGuildId || !interaction.guild || !interaction.channel) {
      return interaction.reply({ content: 'Dieses Ticket kann hier nicht geschlossen werden.', ephemeral: true });
    }
    const ticket = await getTicketByChannel(interaction.channel.id);
    if (!ticket) return interaction.reply({ content: 'Dieses Ticket ist bereits geschlossen oder nicht registriert.', ephemeral: true });

    const member = await getGuildMember(interaction.guild, interaction.user.id);
    const isOwner = ticket.user_id === interaction.user.id;
    const isStaff = isSupportStaff(member);
    if (!isOwner && !isStaff) {
      return interaction.reply({ content: 'Nur der Ticket-Ersteller oder das Support-Team kann dieses Ticket schließen.', ephemeral: true });
    }

    await interaction.deferUpdate();
    let closed;
    try {
      await interaction.channel.permissionOverwrites.edit(ticket.user_id, {
        SendMessages: false,
        AddReactions: false
      });
      await interaction.channel.setName(`closed-${interaction.channel.name}`.slice(0, 95)).catch(() => {});
      db.prepare("UPDATE support_tickets SET status='closed',closed_at=CURRENT_TIMESTAMP,closed_by=? WHERE id=?").run(interaction.user.id, ticket.id);
      db.prepare("UPDATE support_profile_access_requests SET status='revoked',responded_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND status IN ('pending','approved')").run(ticket.id);
      db.prepare("UPDATE support_impersonation_links SET revoked_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND used_at IS NULL AND revoked_at IS NULL").run(ticket.id);
      closed = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(ticket.id);
      await interaction.message.edit({ embeds: [makeTicketEmbed(closed).setDescription(`Dieses Ticket wurde von <@${interaction.user.id}> geschlossen.`)], components: makeTicketControls(closed) });
      await interaction.channel.send({
        embeds: [new EmbedBuilder().setColor(0x7d8798).setTitle('Ticket geschlossen').setDescription(`Geschlossen von <@${interaction.user.id}>. Das Transkript wird archiviert und dir per Direktnachricht zugesendet.`).setTimestamp()],
        allowedMentions: { users: [interaction.user.id] }
      });
    } catch (error) {
      console.error('[support-bot] Ticket konnte nicht geschlossen werden:', error);
      await interaction.followUp({ content: 'Das Ticket konnte nicht geschlossen werden. Bitte prüfe die Bot-Berechtigungen.', ephemeral: true }).catch(() => {});
      return;
    }

    // Ticket closure must not be rolled back just because a DM or archive channel is unavailable.
    let archived = false;
    try {
      const archive = await archiveClosedTicket(interaction.guild, interaction.channel, closed, interaction.user);
      archived = true;
      if (!archive.dmSent) {
        await interaction.channel.send({
          content: `ℹ️ Das Transkript ist archiviert. Eine DM konnte nicht zugestellt werden (${archive.dmError || 'Privatnachrichten möglicherweise deaktiviert'}). Der Kanal wird gleich entfernt.`,
          allowedMentions: { parse: [] }
        }).catch(() => {});
      }
    } catch (archiveError) {
      console.error(`[support-bot] Transkript für Ticket #${ticket.id} konnte nicht vollständig archiviert werden:`, archiveError);
      await sendTicketLog(interaction.guild, closed, 'geschlossen', interaction.user, `Transkript-Archivierung fehlgeschlagen: ${String(archiveError.message || archiveError).slice(0, 500)}`);
      await interaction.channel.send({
        content: '⚠️ Das Ticket wurde geschlossen, aber das Transkript konnte nicht vollständig erstellt werden. Der Kanal bleibt zur Sicherheit bestehen. Bitte informiere einen Administrator.',
        allowedMentions: { parse: [] }
      }).catch(() => {});
    }
    // Delete only after the transcript was safely persisted and the log/DM attempt completed.
    if (archived) {
      await new Promise(resolve => setTimeout(resolve, 2500));
      await interaction.channel.delete(`EH Roleplay Ticket #${ticket.id} geschlossen und archiviert`).catch(error => {
        console.warn(`[support-bot] Geschlossener Ticketkanal #${ticket.id} konnte nicht gelöscht werden:`, error.message);
      });
    }
  }

  async function requestProfileAccess(interaction) {
    if (!interaction.guild || interaction.guildId !== supportGuildId || !interaction.channel) {
      return interaction.reply({ content: 'Diese Aktion ist nur in einem EH-Support-Ticket möglich.', ephemeral: true });
    }
    const ticket = await getTicketByChannel(interaction.channel.id);
    if (!ticket) return interaction.reply({ content: 'Dieses Ticket ist nicht mehr offen.', ephemeral: true });
    const member = await getGuildMember(interaction.guild, interaction.user.id);
    if (!isSupportStaff(member)) return interaction.reply({ content: 'Nur das Support-Team kann einen Profilzugriff anfragen.', ephemeral: true });
    if (ticket.claimed_by !== interaction.user.id) {
      return interaction.reply({ content: 'Bitte claime das Ticket zuerst. Nur die zuständige Supportperson kann den Profilzugriff anfragen.', ephemeral: true });
    }
    const linkedProfile = db.prepare('SELECT id FROM users WHERE discord_id=?').get(ticket.user_id);
    if (!linkedProfile) {
      return interaction.reply({ content: 'Zu diesem Discord-Konto ist kein EH-Profil verknüpft. Deshalb kann keine Profilfreigabe angefragt werden.', ephemeral: true });
    }

    const active = db.prepare("SELECT id,expires_at FROM support_profile_access_requests WHERE ticket_id=? AND staff_discord_id=? AND status='approved' ORDER BY id DESC LIMIT 1")
      .get(ticket.id, interaction.user.id);
    if (active && !isExpired(active.expires_at)) {
      return interaction.reply({ content: 'Du hast bereits eine aktive Freigabe. Nutze „Profil ansehen“ oder erstelle bei Bedarf einen „Support-Login-Link“.', ephemeral: true });
    }
    db.prepare("UPDATE support_profile_access_requests SET status='expired',responded_at=CURRENT_TIMESTAMP WHERE ticket_id=? AND status IN ('pending','approved') AND expires_at<=?")
      .run(ticket.id, new Date().toISOString());
    const pending = db.prepare("SELECT id,staff_discord_id,expires_at FROM support_profile_access_requests WHERE ticket_id=? AND status='pending' ORDER BY id DESC LIMIT 1")
      .get(ticket.id);
    if (pending && !isExpired(pending.expires_at)) {
      const pendingText = pending.staff_discord_id === 'pending-claim'
        ? 'Der Bot hat direkt beim Ticketstart bereits um deine Profilfreigabe gefragt. Bitte antworte über die Buttons unter dieser Nachricht.'
        : `Es gibt bereits eine offene Profilfreigabe-Anfrage von <@${pending.staff_discord_id}>. Bitte warte auf die Entscheidung.`;
      return interaction.reply({ content: pendingText, ephemeral: true, allowedMentions: { parse: [] } });
    }

    const expiresAt = new Date(Date.now() + PROFILE_REQUEST_TTL_MS).toISOString();
    const inserted = db.prepare(`INSERT INTO support_profile_access_requests
      (ticket_id,guild_id,channel_id,owner_discord_id,staff_discord_id,status,expires_at)
      VALUES(?,?,?,?,?,'pending',?)`).run(ticket.id, supportGuildId, interaction.channel.id, ticket.user_id, interaction.user.id, expiresAt);
    const requestId = Number(inserted.lastInsertRowid);
    const updatedTicket = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(ticket.id);
    const newRequest = db.prepare('SELECT * FROM support_profile_access_requests WHERE id=?').get(requestId);
    await interaction.update({
      embeds: makeTicketEmbeds(updatedTicket, newRequest),
      components: makeTicketControls(updatedTicket, newRequest)
    });
    await sendTicketLog(interaction.guild, ticket, 'Profilzugriff angefragt', interaction.user, `Anfrage #${requestId}`);
  }

  async function decideProfileAccess(interaction, requestId, approve) {
    const request = db.prepare('SELECT * FROM support_profile_access_requests WHERE id=?').get(requestId);
    if (!request) return interaction.reply({ content: 'Diese Anfrage wurde nicht gefunden.', ephemeral: true });
    if (interaction.user.id !== request.owner_discord_id) {
      return interaction.reply({ content: 'Nur der betroffene Profilinhaber kann diese Anfrage beantworten.', ephemeral: true });
    }
    if (request.status !== 'pending') {
      return interaction.reply({ content: 'Diese Anfrage wurde bereits beantwortet oder ist nicht mehr gültig.', ephemeral: true });
    }

    const ticketState = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(request.ticket_id);
    const isInitialUnassignedPrompt = request.staff_discord_id === 'pending-claim';
    let nextStatus = approve ? 'approved' : 'denied';
    if (isExpired(request.expires_at)) nextStatus = 'expired';
    if (!ticketState || ticketState.status !== 'open' || (!isInitialUnassignedPrompt && ticketState.claimed_by !== request.staff_discord_id)) {
      nextStatus = 'revoked';
    }
    const approvalWindow = isInitialUnassignedPrompt ? INITIAL_PROFILE_PROMPT_TTL_MS : PROFILE_REQUEST_TTL_MS;
    const nextExpiry = nextStatus === 'approved' ? new Date(Date.now() + approvalWindow).toISOString() : request.expires_at;
    db.prepare('UPDATE support_profile_access_requests SET status=?,responded_at=CURRENT_TIMESTAMP,expires_at=? WHERE id=? AND status=\'pending\'')
      .run(nextStatus, nextExpiry, request.id);

    const updatedTicket = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(request.ticket_id);
    const updatedRequest = db.prepare('SELECT * FROM support_profile_access_requests WHERE id=?').get(request.id);
    await interaction.update({
      embeds: makeTicketEmbeds(updatedTicket, updatedRequest),
      components: makeTicketControls(updatedTicket, updatedRequest)
    });

    const action = nextStatus === 'approved' ? 'Profilzugriff freigegeben'
      : nextStatus === 'denied' ? 'Profilzugriff abgelehnt'
      : nextStatus === 'expired' ? 'Profilzugriff abgelaufen' : 'Profilzugriff ungültig';
    await sendTicketLog(interaction.guild, updatedTicket, action, interaction.user, `Anfrage #${request.id}`);
  }

  async function revokeProfileAccess(interaction, requestId) {
    const request = db.prepare('SELECT * FROM support_profile_access_requests WHERE id=?').get(requestId);
    if (!request) return interaction.reply({ content: 'Die Freigabe wurde nicht gefunden.', ephemeral: true });
    if (interaction.user.id !== request.owner_discord_id) {
      return interaction.reply({ content: 'Nur du kannst diese Profilfreigabe widerrufen.', ephemeral: true });
    }
    if (request.status !== 'approved') return interaction.reply({ content: 'Diese Freigabe ist nicht mehr aktiv.', ephemeral: true });
    db.prepare("UPDATE support_profile_access_requests SET status='revoked',responded_at=CURRENT_TIMESTAMP WHERE id=?").run(request.id);
    db.prepare("UPDATE support_impersonation_links SET revoked_at=CURRENT_TIMESTAMP WHERE request_id=? AND used_at IS NULL AND revoked_at IS NULL").run(request.id);
    const targetUser = db.prepare('SELECT id FROM users WHERE discord_id=?').get(request.owner_discord_id);
    if (targetUser) db.prepare(`INSERT INTO support_impersonation_audit(ticket_id,request_id,staff_discord_id,target_user_id,action,details)
      VALUES(?,?,?,?, 'revoked', 'Nutzer hat die Discord-Zustimmung widerrufen')`)
      .run(request.ticket_id, request.id, request.staff_discord_id, targetUser.id);

    const ticket = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(request.ticket_id);
    const updatedRequest = db.prepare('SELECT * FROM support_profile_access_requests WHERE id=?').get(request.id);
    await interaction.update({
      embeds: makeTicketEmbeds(ticket, updatedRequest),
      components: makeTicketControls(ticket, updatedRequest)
    });
    await sendTicketLog(interaction.guild, ticket, 'Profilfreigabe widerrufen', interaction.user, `Anfrage #${request.id}`);
  }

  async function createSupportLoginLink(interaction) {
    if (!interaction.guild || interaction.guildId !== supportGuildId || !interaction.channel) {
      return interaction.reply({ content: 'Diese Aktion ist nur in einem EH-Support-Ticket möglich.', ephemeral: true });
    }
    const ticket = await getTicketByChannel(interaction.channel.id);
    if (!ticket) return interaction.reply({ content: 'Dieses Ticket ist nicht mehr offen.', ephemeral: true });
    const member = await getGuildMember(interaction.guild, interaction.user.id);
    if (!isSupportStaff(member)) return interaction.reply({ content: 'Nur das Support-Team kann einen Support-Login-Link erstellen.', ephemeral: true });
    if (ticket.claimed_by !== interaction.user.id) {
      return interaction.reply({ content: 'Bitte claime das Ticket zuerst. Nur die zuständige Supportperson kann den Link erstellen.', ephemeral: true });
    }
    const grant = db.prepare(`SELECT * FROM support_profile_access_requests
      WHERE ticket_id=? AND staff_discord_id=? AND status='approved'
      ORDER BY id DESC LIMIT 1`).get(ticket.id, interaction.user.id);
    if (!grant || isExpired(grant.expires_at)) {
      if (grant) db.prepare("UPDATE support_profile_access_requests SET status='expired',responded_at=CURRENT_TIMESTAMP WHERE id=? AND status='approved'").run(grant.id);
      return interaction.reply({ content: 'Es liegt keine aktive Zustimmung vor. Nutze zuerst „Support-Zugriff anfragen“ und warte auf die Zustimmung des Nutzers.', ephemeral: true });
    }
    if (!baseSiteUrl || !/^https?:\/\//i.test(baseSiteUrl) ||
        (process.env.NODE_ENV === 'production' && !baseSiteUrl.toLowerCase().startsWith('https://'))) {
      return interaction.reply({ content: 'Die Website-Adresse ist nicht korrekt oder nicht sicher konfiguriert. Für Support-Login-Links muss die Produktionsdomain HTTPS verwenden.', ephemeral: true });
    }
    const target = db.prepare('SELECT id FROM users WHERE discord_id=?').get(ticket.user_id);
    if (!target) return interaction.reply({ content: 'Zu diesem Discord-Konto wurde kein EH-Profil gefunden.', ephemeral: true });

    // Only the hash is stored; the raw, high-entropy token is delivered privately to the assigned staff member.
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + SUPPORT_LOGIN_LINK_TTL_MS).toISOString();
    db.prepare("UPDATE support_impersonation_links SET revoked_at=CURRENT_TIMESTAMP WHERE request_id=? AND staff_discord_id=? AND used_at IS NULL AND revoked_at IS NULL")
      .run(grant.id, interaction.user.id);
    db.prepare(`INSERT INTO support_impersonation_links
      (request_id,ticket_id,staff_discord_id,target_user_id,token_hash,expires_at)
      VALUES(?,?,?,?,?,?)`).run(grant.id, ticket.id, interaction.user.id, target.id, tokenHash, expiresAt);
    db.prepare(`INSERT INTO support_impersonation_audit(ticket_id,request_id,staff_discord_id,target_user_id,action,details)
      VALUES(?,?,?,?, 'link_created', 'Einmaliger Support-Login-Link erstellt; Token wird nur privat ausgegeben')`)
      .run(ticket.id, grant.id, interaction.user.id, target.id);
    const url = `${baseSiteUrl}/support/assist/${rawToken}`;
    await interaction.reply({
      content: `🔐 **Dein einmaliger Support-Login-Link**\n${url}\n\nDer Link ist 10 Minuten gültig, kann nur einmal eingelöst werden und funktioniert ausschließlich nach Anmeldung mit deinem eigenen, verknüpften Support-Discord-Konto. Die anschließende EH-Supportansicht ist bis zu 15 Minuten schreibgeschützt. Bitte nicht weitergeben.`,
      ephemeral: true,
      allowedMentions: { parse: [] }
    });
    await sendTicketLog(interaction.guild, ticket, 'Support-Login-Link erstellt', interaction.user, `Zustimmung #${grant.id}; einmaliger Link, 10 Minuten gültig`);
  }

  async function viewConsentedProfile(interaction) {
    if (!interaction.guild || interaction.guildId !== supportGuildId || !interaction.channel) {
      return interaction.reply({ content: 'Diese Aktion ist nur in einem EH-Support-Ticket möglich.', ephemeral: true });
    }
    const ticket = await getTicketByChannel(interaction.channel.id);
    if (!ticket) return interaction.reply({ content: 'Dieses Ticket ist nicht mehr offen.', ephemeral: true });
    const member = await getGuildMember(interaction.guild, interaction.user.id);
    if (!isSupportStaff(member)) return interaction.reply({ content: 'Nur das Support-Team kann diese Profilansicht öffnen.', ephemeral: true });
    if (ticket.claimed_by !== interaction.user.id) {
      return interaction.reply({ content: 'Du bist nicht mehr für dieses Ticket zuständig. Der Claim muss aktiv sein.', ephemeral: true });
    }

    const grant = db.prepare(`SELECT * FROM support_profile_access_requests
      WHERE ticket_id=? AND staff_discord_id=? AND status='approved'
      ORDER BY id DESC LIMIT 1`).get(ticket.id, interaction.user.id);
    if (!grant || isExpired(grant.expires_at)) {
      if (grant) db.prepare("UPDATE support_profile_access_requests SET status='expired',responded_at=CURRENT_TIMESTAMP WHERE id=? AND status='approved'").run(grant.id);
      return interaction.reply({ content: 'Keine aktive Freigabe. Bitte frage zuerst über „Profilzugriff anfragen“ und warte auf die Zustimmung des Nutzers.', ephemeral: true });
    }

    const user = db.prepare(`SELECT id,username,discord_id,discord_username,discord_global_name,discord_avatar,role,created_at,support_guild_join_status
      FROM users WHERE discord_id=?`).get(ticket.user_id);
    if (!user) {
      return interaction.reply({ content: 'Zu diesem Discord-Konto wurde kein EH-Profil gefunden. Es werden keine anderen Konten durchsucht.', ephemeral: true });
    }

    const servers = db.prepare(`SELECT name,status,rp_tag,communication_tag,created_at
      FROM servers WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 5`).all(user.id);
    const avatarUrl = user.discord_avatar && user.discord_id
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(ticket.user_id)}/${encodeURIComponent(user.discord_avatar)}.png?size=128`
      : null;
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('EH-Profil · freigegebene Ansicht')
      .setDescription('Nur lesende Supportansicht · Zustimmung erteilt · läuft nach 15 Minuten ab.')
      .addFields(
        { name: 'EH-Benutzername', value: String(user.username || '—'), inline: true },
        { name: 'Discord', value: user.discord_username ? `@${user.discord_username}` : 'Verbunden', inline: true },
        { name: 'Anzeigename', value: String(user.discord_global_name || '—'), inline: true },
        { name: 'EH-Rolle', value: String(user.role || 'Nutzer'), inline: true },
        { name: 'Konto erstellt', value: String(user.created_at || 'Unbekannt'), inline: true },
        { name: 'Support-Server', value: String(user.support_guild_join_status || 'Unbekannt'), inline: true }
      );
    if (avatarUrl) embed.setThumbnail(avatarUrl);
    if (servers.length) {
      const lines = servers.map(server => {
        const status = server.status === 'approved' ? 'Freigegeben' : server.status === 'pending' ? 'In Prüfung' : server.status === 'rejected' ? 'Abgelehnt' : 'Ausgeblendet';
        const tags = [server.rp_tag, server.communication_tag].filter(Boolean).join(' · ');
        return `**${String(server.name).slice(0, 80)}** — ${status}${tags ? `\n${tags}` : ''}`;
      });
      embed.addFields({ name: 'Eingetragene Server', value: lines.join('\n\n').slice(0, 1000) });
    } else {
      embed.addFields({ name: 'Eingetragene Server', value: 'Noch keine Server eingetragen.' });
    }
    embed.setFooter({ text: `Freigabe #${grant.id} · Passwörter, E-Mail und Tokens bleiben verborgen` }).setTimestamp();

    db.prepare('UPDATE support_profile_access_requests SET view_count=view_count+1,last_viewed_at=CURRENT_TIMESTAMP WHERE id=?').run(grant.id);
    await interaction.reply({ embeds: [embed], ephemeral: true });
    await sendTicketLog(interaction.guild, ticket, 'Profilansicht geöffnet', interaction.user, `Freigabe #${grant.id}; lesende Ansicht`);
  }

  function normalizeSupportText(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\bkan\b/g, 'kann')
      .replace(/\bkomentare?\b/g, 'kommentare')
      .replace(/\bupvoten\b/g, 'upvote')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatSupportDate(value) {
    if (!value) return 'unbekannt';
    const raw = String(value);
    const parsed = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw);
    if (!Number.isFinite(parsed.getTime())) return raw;
    return new Intl.DateTimeFormat('de-DE', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Berlin'
    }).format(parsed);
  }

  function humanizeDuration(milliseconds) {
    const days = Math.max(0, Math.floor(milliseconds / 86400000));
    const years = Math.floor(days / 365);
    const months = Math.floor((days % 365) / 30);
    const restDays = days - years * 365 - months * 30;
    const parts = [];
    if (years) parts.push(`${years} ${years === 1 ? 'Jahr' : 'Jahre'}`);
    if (months) parts.push(`${months} ${months === 1 ? 'Monat' : 'Monate'}`);
    if (restDays || !parts.length) parts.push(`${restDays} ${restDays === 1 ? 'Tag' : 'Tage'}`);
    return parts.join(', ');
  }

  function loadConsentedAccountContext(ticket) {
    if (!ticket?.id || !ticket?.user_id) return null;
    const grant = db.prepare(`SELECT id,staff_discord_id,expires_at,status
      FROM support_profile_access_requests
      WHERE ticket_id=? AND owner_discord_id=? AND status='approved'
      ORDER BY id DESC LIMIT 1`).get(ticket.id, ticket.user_id);
    if (!grant || isExpired(grant.expires_at)) return null;
    if (grant.staff_discord_id !== 'pending-claim' && grant.staff_discord_id !== ticket.claimed_by) return null;

    const user = db.prepare(`SELECT id,username,discord_id,discord_username,discord_global_name,created_at,role,support_guild_join_status
      FROM users WHERE discord_id=? LIMIT 1`).get(ticket.user_id);
    if (!user) return null;

    const servers = db.prepare(`SELECT
        s.id,s.name,s.status,s.votes,s.views,s.discord_clicks,s.game_clicks,s.created_at,s.updated_at,s.last_user_edit_at,s.ingame_server_id,
        (SELECT COUNT(*) FROM server_comments c WHERE c.server_id=s.id) AS comment_count,
        EXISTS(SELECT 1 FROM server_premium sp WHERE sp.server_id=s.id AND (sp.expires_at IS NULL OR sp.expires_at > unixepoch())) AS premium_active,
        (SELECT frame_key FROM server_premium sp WHERE sp.server_id=s.id AND (sp.expires_at IS NULL OR sp.expires_at > unixepoch())) AS premium_frame
      FROM servers s WHERE s.owner_user_id=? ORDER BY s.created_at DESC LIMIT 20`).all(user.id);

    const ownComments = db.prepare('SELECT COUNT(*) AS count FROM server_comments WHERE user_id=?').get(user.id)?.count || 0;
    return { grant, user, servers, ownComments };
  }

  function getConsentHint(ticket) {
    if (!ticket?.id || !ticket?.user_id) return 'Für persönliche Kontoinformationen benötige ich deine ausdrückliche Zustimmung über die Freigabe-Nachricht am Anfang dieses Tickets. Allgemeine Hilfe kann ich auch ohne Freigabe geben.';
    const linkedProfile = db.prepare('SELECT id FROM users WHERE discord_id=? LIMIT 1').get(ticket.user_id);
    if (!linkedProfile) return `Zu deinem Discord-Konto ist noch kein EH-Profil verknüpft. Erstelle dein Profil zuerst über ${baseSiteUrl}/profile/login. Danach kann der Bot in einem neuen Ticket – mit deiner Zustimmung – deine EH-Profilinformationen nutzen.`;
    const request = db.prepare(`SELECT status,expires_at FROM support_profile_access_requests
      WHERE ticket_id=? AND owner_discord_id=? ORDER BY id DESC LIMIT 1`).get(ticket.id, ticket.user_id);
    if (request?.status === 'denied') return 'Du hast die Profilfreigabe abgelehnt. Das respektiere ich. Ich kann dir weiterhin allgemeine Schritte erklären, aber keine persönlichen Kontodaten auslesen.';
    if (request?.status === 'revoked') return 'Du hast die Profilfreigabe widerrufen. Das respektiere ich. Für persönliche Kontodaten wäre eine neue freiwillige Freigabe nötig; allgemeine Hilfe funktioniert weiterhin.';
    if (request?.status === 'pending') return 'Bitte nutze zuerst die Buttons unter „Darf der Support dein EH-Konto ansehen?“ und wähle „Konto-Infos erlauben“. Ohne Zustimmung lese ich keine persönlichen Kontodaten.';
    if (request?.status === 'expired') return 'Die vorherige Profilfreigabe ist abgelaufen. Ein Teammitglied kann bei Bedarf eine neue Anfrage senden. Ohne aktive Zustimmung lese ich keine persönlichen Kontodaten.';
    return 'Für persönliche Kontoinformationen benötige ich deine ausdrückliche Zustimmung über die Freigabe-Nachricht am Anfang dieses Tickets. Allgemeine Hilfe kann ich auch ohne Freigabe geben.';
  }

  function statusLabel(status) {
    return ({ approved: 'freigegeben', pending: 'in Prüfung', rejected: 'abgelehnt', hidden: 'ausgeblendet' })[status] || 'unbekannter Status';
  }

  function chooseOwnedServer(context, normalizedText) {
    if (!context?.servers?.length) return null;
    const byName = context.servers.find(server => {
      const name = normalizeSupportText(server.name);
      return name.length >= 3 && normalizedText.includes(name);
    });
    return byName || (context.servers.length === 1 ? context.servers[0] : null);
  }

  function personalizedAccountReply(content, ticket, context) {
    const q = normalizeSupportText(content);
    const personalQuestion = /\b(profilalter|kontoalter|accountalter|mein profil|meine profil|mein konto|mein account|meine server|meinen server|meinem server|mein server|mein upvote|meine upvotes|mein serverstatus|meine kommentare|wie lange gibt es mein|seit wann gibt es mein|wie alt ist mein|wie viele server habe ich|wieviel server habe ich|wie viele kommentare unter meinem server|wie viele upvotes hat mein server|mein premium|premium status|ist mein server premium|hat mein server premium)\b/.test(q);

    if (!context) {
      // General how-to questions never require account access; only personal facts do.
      const generalHowTo = (/(\bwie kann ich\b|\bwie kann man\b|\bwo kann ich\b)/.test(q) && /\b(upvot\w*|vot\w*|kommentar\w*|komment\w*|server eintragen)\b/.test(q)) || /\b(wie oft|wie haeufig|wie haufig)\b.*\b(upvot\w*|vot\w*|abstimm\w*)\b/.test(q);
      if (personalQuestion && !generalHowTo) {
        return { intent: 'account_consent_required', text: getConsentHint(ticket) };
      }
      return null;
    }

    const { user, servers } = context;
    const created = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(user.created_at || ''))
      ? `${String(user.created_at).replace(' ', 'T')}Z` : user.created_at);
    const profileDate = formatSupportDate(user.created_at);
    const profileAge = Number.isFinite(created.getTime()) ? humanizeDuration(Date.now() - created.getTime()) : 'unbekannt';
    const server = chooseOwnedServer(context, q);
    const asksProfileAge = /\b(profilalter|kontoalter|accountalter)\b|\b(wie lange|seit wann|wie alt|wann).{0,55}\b(profil|konto|account|registrier\w*)\b|\b(profil|konto|account)\b.{0,55}\b(alter|alt|erstellt|registriert|besteht|angelegt)\b|\bregistrier\w*\b/.test(q);
    if (asksProfileAge) {
      return { intent: 'account_profile_age', text: `Dein EH-Profil **${user.username}** wurde am **${profileDate}** erstellt. Es besteht damit seit ungefähr **${profileAge}**. Diese Angabe stammt direkt aus deinem EH-Konto.` };
    }

    if (/\b(habe ich|ist mein|wurde mein|ist das).{0,35}\b(profil|konto|account)\b.{0,25}\b(erkannt|verbunden|verknupft|verknuepft)\b|\b(profil|konto|account)\b.{0,35}\b(erkannt|verbunden|verknupft|verknuepft)\b/.test(q)) {
      return { intent: 'account_recognized', text: `Ja. Dein EH-Profil ist mit diesem Discord-Konto verknüpft. Erkannter EH-Benutzername: **${user.username}**. Profil erstellt: **${profileDate}**.` };
    }

    const asksGameStatus = /\b(ingame|in.?game|spielserver|live.?status|spielerzahl|wie viele spieler|online.?spieler)\b/.test(q) && /\b(mein|meine|server|online|status|spieler)\b/.test(q);
    if (asksGameStatus) {
      if (!server) return { intent: 'account_game_status', text: servers.length > 1 ? `Du hast mehrere Server. Nenne mir bitte den Namen des Servers, dessen Ingame-Status du meinst. Deine Server: ${servers.map(item => item.name).join(', ')}` : 'Unter deinem Profil ist noch kein eigener Server eingetragen.' };
      if (!server.ingame_server_id) return { intent: 'account_game_status', text: `Für **${server.name}** ist noch keine EH-Ingame-Server-ID verknüpft. Trage die privateServerId aus der öffentlichen EH-API in deinem Server-Eintrag ein: ${baseSiteUrl}/profile`, url: `${baseSiteUrl}/profile`, buttonLabel: 'Profil öffnen' };
      const live = ehGameApi.get(server.ingame_server_id);
      if (!live) return { intent: 'account_game_status', text: `Ich finde **${server.name}** momentan nicht in der aktuellen EH-Live-Liste. Der Server kann offline sein oder die API hat ihn gerade nicht gemeldet.` };
      return { intent: 'account_game_status', text: `Live-Status für **${server.name}** (EH API): **${live.full ? 'Voll' : 'Online'}** · **${live.currentPlayers ?? '?'} / ${live.maxPlayers ?? '?'} Spieler** · Warteschlange: **${live.queueLength}**.` };
    }

    const asksServerCount = /^(wie viele|wieviel|anzahl)\s+(eigene\s+)?server\b/.test(q) || /\b(anzahl meiner server|wie viele server habe ich|wieviel server habe ich|server habe ich|server sind bei mir eingetragen)\b/.test(q);
    if (asksServerCount) {
      if (!servers.length) return { intent: 'account_server_count', text: `Ich habe dein EH-Profil **${user.username}** geprüft: Aktuell ist kein Server unter deinem Konto eingetragen. Du kannst einen Server hier einreichen: ${baseSiteUrl}/submit`, url: `${baseSiteUrl}/submit`, buttonLabel: 'Server eintragen' };
      const lines = servers.map(item => `• **${item.name}** — ${statusLabel(item.status)}`).join('\n');
      return { intent: 'account_server_count', text: `Unter deinem EH-Profil **${user.username}** sind **${servers.length} Server** eingetragen:\n${lines}\n\nDeine Server verwaltest du hier: ${baseSiteUrl}/profile`, url: `${baseSiteUrl}/profile`, buttonLabel: 'Meine Server öffnen' };
    }

    const asksServerStats = /\b(wieviel|wie viele|anzahl|statistik|stats|zahlen|wie steht|wie lauft|wie läuft|details|daten)\b/.test(q) && /\b(upvote|upvot\w*|vote|vot\w*|aufruf|klick|statistik|stats)\b/.test(q);
    const asksVoteFrequency = /\b(wie oft|wie haeufig|wie haufig|wann wieder|nochmal|erneut|wartezeit|12 stunden)\b/.test(q) && /\b(upvote|upvot|vote|vot|abstimm|stimm)\w*\b/.test(q);
    const asksVoteHow = /\b(wie kann ich|wie kann man|wo kann ich|wie funktioniert|wie geht|wo finde ich|wie gebe ich)\b/.test(q) && /\b(upvote|upvot|vote|vot|abstimm|stimm)\w*\b/.test(q);
    const asksVoteCount = /\b(wieviel|wie viele|anzahl|wie hoch|stand|gesamt)\b/.test(q) && /\b(upvote|upvot|vote|vot|stimm)\w*\b/.test(q);

    if (asksVoteFrequency) {
      return { intent: 'vote_frequency_personal', text: 'Auf EH Roleplay gilt aktuell ein Limit von **einem Upvote innerhalb von 24 Stunden**; Mitglieder im EH-Support-Discord können nach verifizierter Mitgliedschaft alle **12 Stunden** abstimmen. Das Zeitlimit wird über einen Browser-Cookie durchgesetzt. Wenn du beim Abstimmen in deinem EH-Profil angemeldet bist, kann der Vote zusätzlich für deine optionale Discord-DM-Erinnerung zugeordnet werden. Eine persönliche Vote-Historie gibt es aktuell nicht.' };
    }
    if (asksVoteCount || asksServerStats || /\b(upvotes|votes|stimmen)\b/.test(q)) {
      if (server) return { intent: 'account_server_votes', text: `Aktuelle Daten zu **${server.name}**:\n• Upvotes: **${server.votes}**\n• Aufrufe: **${server.views}**\n• Discord-Klicks: **${server.discord_clicks}**\n• Spiel-Klicks: **${server.game_clicks}**\n• Kommentare: **${server.comment_count}**\n• Status: **${statusLabel(server.status)}**\n\nDie Zahlen stammen aus dem aktuellen EH-Datenbankstand.`, url: `${baseSiteUrl}/server/${server.id}`, buttonLabel: 'Serverdetails öffnen' };
      if (servers.length > 1) {
        const lines = servers.map(item => `• **${item.name}** — ${item.votes} Upvotes · ${item.views} Aufrufe · ${item.comment_count} Kommentare`).join('\n');
        return { intent: 'account_server_votes', text: `Hier sind die aktuellen Zahlen deiner eingetragenen Server:\n${lines}\n\nWenn du eine bestimmte Statistik meinst, nenne bitte den Servernamen.` };
      }
      if (!servers.length) return { intent: 'account_server_votes', text: 'Unter deinem EH-Profil ist aktuell kein eigener Server eingetragen. Für allgemeine Fragen zu Upvotes: Öffne die Serverliste, wähle einen Server und klicke auf „Upvote“. Es gilt ein Limit von einem Upvote alle 24 Stunden; verifizierte Mitglieder des EH-Support-Discords können alle 12 Stunden abstimmen.' };
      return { intent: 'account_server_votes', text: `Dein Server **${servers[0].name}** hat aktuell **${servers[0].votes} Upvotes** und **${servers[0].views} Aufrufe**. Für weitere Statistiken nenne bitte den Servernamen.` };
    }

    if (asksVoteHow) {
      if (server) return { intent: 'vote_how_personal', text: `So upvotest du **${server.name}**:\n1. Öffne die Serverseite: ${baseSiteUrl}/server/${server.id}\n2. Klicke dort auf **Upvote**.\n3. Bei erfolgreicher Abstimmung steigt der öffentliche Upvote-Zähler.\n\nDas Limit beträgt regulär einen Upvote alle 24 Stunden. Wenn du angemeldet bist und deine Mitgliedschaft im EH-Support-Discord verifiziert wird, gilt für dich ein Limit von 12 Stunden. Die Abstimmung selbst bleibt an deinen Browser-Cookie gebunden.`, url: `${baseSiteUrl}/server/${server.id}`, buttonLabel: 'Meinen Server öffnen' };
      return { intent: 'vote_how_personal', text: `Öffne die Serverliste ${baseSiteUrl}/servers, wähle den gewünschten Server aus und klicke auf seiner Detailseite auf **Upvote**. Es gilt ein Limit von einem Upvote alle 24 Stunden; verifizierte Mitglieder des EH-Support-Discords können alle 12 Stunden abstimmen. Das Zeitlimit wird über deinen Browser-Cookie verwaltet; wenn du beim Abstimmen angemeldet bist, kann der Vote für die optionale DM-Erinnerung deinem EH-Konto zugeordnet werden. Eine persönliche Vote-Historie gibt es aktuell nicht.`, url: `${baseSiteUrl}/servers`, buttonLabel: 'Serverliste öffnen' };
    }

    if (/\b(server|eintrag)\b.{0,40}\b(status|freigegeben|freigabe|pruefung|abgelehnt|sichtbar|online)\b|\b(status|freigegeben|freigabe|pruefung|abgelehnt|sichtbar)\b.{0,40}\b(server|eintrag)\b/.test(q)) {
      if (server) return { intent: 'account_server_status', text: `Der Server **${server.name}** hat aktuell den Status **${statusLabel(server.status)}**.\n${server.status === 'pending' ? 'Das Team muss den Eintrag noch prüfen.' : server.status === 'rejected' ? 'Bitte prüfe den Ablehnungshinweis in deinem Profil.' : server.status === 'approved' ? 'Der Eintrag ist freigegeben und kann in der öffentlichen Serverliste erscheinen.' : 'Der Eintrag ist derzeit ausgeblendet.'}` };
      if (servers.length > 1) return { intent: 'account_server_status', text: `Du hast mehrere Server. Nenne mir bitte den Namen des Servers, dessen Status du wissen möchtest.\n${servers.map(item => `• ${item.name}: ${statusLabel(item.status)}`).join('\n')}` };
      return { intent: 'account_server_status', text: 'Ich finde aktuell keinen eigenen Server unter deinem EH-Profil. Wenn du gerade einen Antrag abgeschickt hast, prüfe nach dem Login dein Profil. Neue Einträge starten normalerweise mit „In Prüfung“.' };
    }

    if (/\b(wieviel|wie viele|anzahl)\b/.test(q) && /\b(kommentar\w*|komment\w*)\b/.test(q)) {
      if (/\b(habe ich|von mir|geschrieben|meine kommentare|veroeffentlicht)\b/.test(q)) return { intent: 'account_comment_count', text: `Mit deinem EH-Konto **${user.username}** hast du bisher **${context.ownComments} Kommentare** geschrieben.` };
      if (server) return { intent: 'account_server_comments', text: `Unter **${server.name}** befinden sich aktuell **${server.comment_count} öffentliche Kommentare**. Du kannst sie auf der Serverseite ansehen: ${baseSiteUrl}/server/${server.id}`, url: `${baseSiteUrl}/server/${server.id}`, buttonLabel: 'Kommentare ansehen' };
      return { intent: 'account_comment_count', text: `Mit deinem EH-Konto **${user.username}** hast du bisher **${context.ownComments} Kommentare** geschrieben. Wenn du die Kommentare unter einem deiner Server meinst, nenne bitte den Servernamen.` };
    }

    if (/\b(kommentar\w*|komment\w*)\b/.test(q) && /\b(meine|mein|habe ich|geschrieben|veroeffentlicht|veröffentlicht)\b/.test(q)) {
      return { intent: 'account_my_comments', text: `Mit deinem EH-Konto **${user.username}** hast du bisher **${context.ownComments} Kommentare** veröffentlicht. Kommentare unter deinen eigenen Servern sind zusätzlich auf der jeweiligen Serverseite sichtbar.` };
    }

    if (/\b(wie lange|wann wieder|wann kann|bearbeit\w*|aender\w*|andern|aktualisier\w*)\b/.test(q) && /\b(server|eintrag)\b/.test(q)) {
      if (server) {
        const lastEdit = Number(server.last_user_edit_at || 0);
        const remaining = lastEdit ? Math.max(0, 7200 - Math.floor(Date.now() / 1000 - lastEdit)) : 0;
        if (remaining > 0) return { intent: 'account_edit_cooldown', text: `Du kannst **${server.name}** in ungefähr **${Math.floor(remaining / 3600)} Std. ${Math.floor((remaining % 3600) / 60)} Min.** wieder bearbeiten. EH Roleplay verwendet nach einer Änderung eine 2-Stunden-Sperre. Danach kannst du im Profil auf „Bearbeiten“ gehen: ${baseSiteUrl}/profile`, url: `${baseSiteUrl}/profile`, buttonLabel: 'Zum Profil' };
        return { intent: 'account_edit_cooldown', text: `Für **${server.name}** ist aktuell keine 2-Stunden-Bearbeitungssperre mehr aktiv. Öffne dein Profil und wähle beim Server „Bearbeiten“: ${baseSiteUrl}/profile`, url: `${baseSiteUrl}/profile`, buttonLabel: 'Zum Profil' };
      }
    }

    if (/\b(support.?server|discord.?server|beitreten|joined|mitglied)\b/.test(q) && /\b(bin ich|schon|status|beigetreten|beitreten)\b/.test(q)) {
      const joinStatus = user.support_guild_join_status || 'unknown';
      const label = joinStatus === 'joined' || joinStatus === 'already_member' ? 'Ja, dein EH-Konto hat den Support-Server als beigetreten gespeichert.' : `Der gespeicherte Beitrittsstatus lautet: **${joinStatus}**.`;
      return { intent: 'account_support_guild', text: `${label} Falls Discord dich im Server bereits als Mitglied zeigt, ist alles in Ordnung.` };
    }

    if (/\b(premium|rahmen|weihnachtsrahmen|schneerahmen)\b/.test(q) && /\b(habe ich|ist mein|mein server|welcher|welche|wie lange|ablauf|aktiv|aktiviert)\b/.test(q)) {
      if (!server && servers.length > 1) return { intent: 'account_premium_status', text: `Du hast mehrere Server. Welchen meinst du?\n${servers.map(item => `• ${item.name}: ${item.premium_active ? 'Premium aktiv' : 'Kein Premium'}`).join('\n')}` };
      if (server) {
        const frameLabels = { aurora: 'Aurora', snow: 'Schnee', christmas: 'Weihnachten', gold: 'Gold', neon: 'Neon' };
        const premiumState = server.premium_active ? `Premium ist für **${server.name}** aktiv. Dein gewählter Rahmen: **${frameLabels[server.premium_frame] || 'Aurora'}**.` : `Für **${server.name}** ist aktuell kein aktives Premium hinterlegt.`;
        return { intent: 'account_premium_status', text: `${premiumState} Du kannst deinen Status und den Rahmen im Premium Hub verwalten: ${baseSiteUrl}/premium`, url: `${baseSiteUrl}/premium`, buttonLabel: 'Premium Hub öffnen' };
      }
      return { intent: 'account_premium_status', text: `Deine Premium-Server und Rahmen kannst du im Premium Hub ansehen: ${baseSiteUrl}/premium`, url: `${baseSiteUrl}/premium`, buttonLabel: 'Premium Hub öffnen' };
    }

    if (asksServerStats && servers.length === 1 && server) {
      return { intent: 'account_server_stats', text: `**${server.name}** — ${statusLabel(server.status)}\nUpvotes: ${server.votes} · Aufrufe: ${server.views} · Kommentare: ${server.comment_count}` };
    }
    return null;
  }

  const autoReplies = [

    {
      intent: 'premium_how',
      match: /\b(premium|premium.?code|premium.?rahmen|schneerahmen|weihnachtsrahmen)\b.{0,70}\b(wie|wo|aktiv|einloes|einlös|code|bekomm|waehl|wähl|aender|änder|nutzen|funktion)\b/i,
      text: `Öffne den Premium Hub unter ${baseSiteUrl}/premium. Wähle dort deinen eigenen EH-Server aus und gib einen gültigen Premium-Code ein. Danach kannst du einen animierten Rahmen auswählen. Dein Server erhält außerdem das Premium-Tag und eine hervorgehobene Darstellung auf den Serverkarten und der Detailseite.`,
      url: `${baseSiteUrl}/premium`,
      buttonLabel: 'Premium Hub öffnen'
    },
    {
      intent: 'premium_code_issue',
      match: /\b(premium.?code|code)\b.{0,50}\b(geht nicht|ungueltig|ungültig|funktioniert nicht|bereits benutzt|abgelaufen)\b/i,
      text: 'Premium-Codes können nur einmal eingelöst werden und sind an den ausgewählten eigenen EH-Server gebunden. Prüfe, ob du den Code vollständig und ohne zusätzliche Zeichen eingegeben hast. Wenn er weiterhin abgelehnt wird, sende dem Support bitte nur den Code-Suffix (die letzten vier Zeichen), niemals einen vollständigen noch gültigen Code.',
      url: `${baseSiteUrl}/premium`,
      buttonLabel: 'Premium Hub öffnen'
    },
    {
      intent: 'top10',
      match: /\b(top\s*10|top10|top ten|beliebteste[nr]? server|server.?ranking|rangliste|meiste upvotes)\b/i,
      text: `Die aktuelle EH-Roleplay Top 10 findest du hier: ${baseSiteUrl}/top10`,
      url: `${baseSiteUrl}/top10`,
      buttonLabel: 'Top 10 öffnen'
    },
    {
      intent: 'ingame_server_select',
      match: /\b(ingame|in game|spielserver|private server|privateserver)\b.{0,90}\b(auswahl|auswaehl|waehl|wähl|verknupf|verknuepf|verbinde|verlink|eintrag|hinzufueg|hinzufüg)\w*\b|\b(wie|wo|womit).{0,45}\b(ingame|spielserver|private server)\b.{0,55}\b(auswahl|auswaehl|waehl|wähl|verknupf|verbinde|verlink|hinzufueg)\w*\b/i,
      text: `Beim Eintragen oder Bearbeiten deines EH-Servers kannst du im Feld „Emergency-Hamburg-Ingame-Server“ die Live-Liste durchsuchen und den passenden Server auswählen. Die Auswahl übernimmt automatisch die eindeutige privateServerId. Öffne dein Profil: ${baseSiteUrl}/profile`,
      url: `${baseSiteUrl}/profile`, buttonLabel: 'Profil öffnen'
    },
    {
      intent: 'ingame_server_id_help',
      match: /\b(private.?server.?id|server.?id aus der api|eh api id|api id|uuid).{0,50}\b(find|bekomm|eintrag|eingeb|brauch|wo|wie)\w*\b|\b(wie|wo).{0,40}\b(private.?server.?id|server.?id aus der api)\b/i,
      text: `Du musst die ID normalerweise nicht mehr manuell kopieren. Öffne dein Profil und bearbeite deinen Server. Im Feld „Emergency-Hamburg-Ingame-Server“ kannst du den aktiven Server suchen und auswählen. Die privateServerId wird dann automatisch gespeichert: ${baseSiteUrl}/profile`,
      url: `${baseSiteUrl}/profile`, buttonLabel: 'Server bearbeiten'
    },
    {
      intent: 'ingame_server_not_visible',
      match: /\b(ingame|in game|live|spiel).{0,55}\b(server|status|liste).{0,45}\b(nicht angezeigt|nicht da|fehlt|nicht gefunden|nicht sichtbar|unsichtbar|nicht gelistet|taucht nicht auf|offline|weg)\b|\b(server|status|ingame).{0,45}\b(nicht in der api|nicht in der live liste|nicht gefunden|nicht sichtbar|nicht gelistet|taucht nicht auf)\b/i,
      text: 'Die Ingame-Auswahl zeigt nur Server, die aktuell in der öffentlichen Emergency-Hamburg-API enthalten sind. Prüfe, ob der private Server aktiv und öffentlich gelistet ist. Bei einer API-Störung kann die Liste vorübergehend leer oder veraltet sein. Versuche es nach kurzer Zeit erneut.'
    },
    {
      intent: 'ingame_queue_full',
      match: /\b(warteschlange|queue|voll|full|keine plaetze|keine plätze|platz frei|spielerlimit|maximalspieler)\b/i,
      text: 'Der Live-Status zeigt die aktuelle Spielerzahl, maximale Plätze und Warteschlange des verknüpften Ingame-Servers. „Voll“ bedeutet, dass die maximale Spielerzahl erreicht ist. Die Werte werden automatisch aus der öffentlichen EH-API aktualisiert.'
    },
    {
      intent: 'ingame_status_refresh',
      match: /\b(wie oft|wann|wie schnell|aktualisier|refresh|aktuell).{0,50}\b(live|ingame|spielerzahl|serverstatus|api)\b/i,
      text: 'Die EH-Live-Daten werden auf der Website ungefähr alle 30 Sekunden aktualisiert. Kurzzeitige Abweichungen sind möglich, wenn die öffentliche API gerade verzögert antwortet.'
    },
    {
      intent: 'upvote_reminder_missing',
      match: /\b(keine|keinerlei|nicht bekommen|kam nicht|kommt nicht|erhalte keine|bekomme keine|wurde nicht|ist nicht).{0,65}\b(erinnerung|nachricht|dm|direktnachricht|upvote)\b|\b(upvote|vote).{0,45}\b(erinnerung|dm|benachrichtigung)\b.{0,25}\b(nicht|keine)\b/i,
      text: 'Prüfe zuerst, ob die Upvote-Erinnerung in deinem Profil aktiviert ist und Discord-Direktnachrichten vom EH-Bot zulässt. Ein Vote wird nur deinem Profil zugeordnet, wenn du beim Abstimmen angemeldet bist. Anonyme Votes können keine persönliche Erinnerung auslösen.'
    },
    {
      intent: 'upvote_reminder_enable',
      match: /\b(dm|direktnachricht|erinnerung|erinnere|benachrichtigung).{0,55}\b(upvote|vote|abstimm)\w*\b|\b(upvote|vote).{0,55}\b(dm|direktnachricht|erinnerung|benachrichtigung)\b/i,
      text: `Die Upvote-DM-Erinnerung kannst du in deinem EH-Profil aktivieren. Melde dich über Discord an und öffne den Profilbereich. Wenn ein während des Logins deinem EH-Konto zugeordneter Upvote wieder bereit ist, versucht der Bot dir eine Discord-DM zu senden: ${baseSiteUrl}/profile`,
      url: `${baseSiteUrl}/profile`, buttonLabel: 'Erinnerung einstellen'
    },
    {
      intent: 'upvote_limit_explain',
      match: /\b(24|12)\s*(stunden|std|h)\b.{0,45}\b(upvote|vote|abstimm)\w*\b|\b(upvote|vote).{0,45}\b(24|12)\s*(stunden|std|h)\b/i,
      text: 'Das normale Upvote-Limit beträgt 24 Stunden pro Browser. Wenn du mit deinem EH-Profil angemeldet bist und deine Mitgliedschaft im EH-Support-Discord bestätigt wird, gilt ein 12-Stunden-Limit. Wenn die Mitgliedschaftsprüfung nicht erreichbar ist, wird vorsichtshalber das 24-Stunden-Limit verwendet.'
    },
    {
      intent: 'top10_how',
      match: /\b(wie komm|wie schaff|wie steigt|rang|platzierung|ranking|top ?10).{0,55}\b(server|upvote|stimmen|rangliste)\b/i,
      text: `Die Top 10 basiert auf den Gesamt-Upvotes freigegebener EH-Server. Du findest die aktuelle Rangliste hier: ${baseSiteUrl}/top10. Teile deinen Server auf faire Weise und bitte deine Community, nach den geltenden Upvote-Regeln abzustimmen.`,
      url: `${baseSiteUrl}/top10`, buttonLabel: 'Top 10 ansehen'
    },
    {
      intent: 'server_views_explain',
      match: /\b(aufruf|besucher|views|klicks|besucht).{0,45}\b(server|profil|eintrag)\b|\b(wie viele|wieviel).{0,45}\b(aufruf|besucher|views)\b/i,
      text: 'Aufrufe zeigen, wie oft die öffentliche Detailseite deines Servers geöffnet wurde. Die Zahl findest du auf der Serverseite und – nach deiner freiwilligen Profilfreigabe – kann der Bot sie dir auch direkt im Ticket nennen.'
    },
    {
      intent: 'server_description_help',
      match: /\b(beschreibung|text).{0,45}\b(server|eintrag)\b.{0,35}\b(aender|ändern|bearbeit|schreib|hinzufueg|hinzufüg)\w*\b|\b(wie|wo).{0,35}\b(serverbeschreibung|beschreibung vom server)\b/i,
      text: `Die Serverbeschreibung kannst du im Profil unter deinem Server über „Bearbeiten“ ändern. Nach dem Speichern wird der Eintrag erneut geprüft. Während der zweistündigen Bearbeitungssperre sind weitere Änderungen vorübergehend nicht möglich: ${baseSiteUrl}/profile`,
      url: `${baseSiteUrl}/profile`, buttonLabel: 'Profil öffnen'
    },
    {
      intent: 'server_ingame_code_help',
      match: /\b(roblox|ingame|spiel).{0,35}\b(code|link|beitreten|join)\b|\b(code|link).{0,35}\b(roblox|ingame server)\b/i,
      text: 'Der Server-Code bzw. Roblox-Link wird im Servereintrag hinterlegt. Öffne die Detailseite und nutze den Beitreten-/Server-Code-Bereich. Teile keine privaten Zugangsdaten oder fremden Einladungslinks, zu deren Nutzung du nicht berechtigt bist.'
    },
    {
      intent: 'comment_delete_edit',
      match: /\b(kommentar|kommentare).{0,45}\b(loeschen|löschen|bearbeiten|aendern|ändern|entfernen)\b/i,
      text: 'Kommentare können derzeit nicht von jedem Nutzer beliebig bearbeitet werden. Wenn du einen eigenen Kommentar korrigieren oder entfernen möchtest, nenne im Ticket die betroffene Serverseite und den Kommentar. Das Team prüft die Anfrage.'
    },
    {
      intent: 'server_approval_time',
      match: /\b(wie lange|wann|wie schnell).{0,50}\b(freigabe|pruefung|prüfung|server eintrag|servereintrag)\b/i,
      text: 'Neue Servereinträge und Änderungen werden vom EH-Team geprüft. Es gibt keine garantierte feste Bearbeitungszeit. Den aktuellen Status findest du in deinem EH-Profil.'
    },
    {
      intent: 'partner_apply',
      match: /\b(partner|partnerschaft).{0,45}\b(bewerb|anfrag|beantrag|bekomm|machen)\w*\b|\b(wie|wo).{0,35}\b(partner werden|partnerschaft)\b/i,
      text: `Informationen zu Partnerschaften findest du auf der EH-Roleplay-Website unter Partnerschaften. Öffne die Seite und prüfe dort die Voraussetzungen und Kontaktmöglichkeiten: ${baseSiteUrl}/partners`,
      url: `${baseSiteUrl}/partners`, buttonLabel: 'Partnerschaften öffnen'
    },
    {
      intent: 'team_application_status',
      match: /\b(appy|bewerbung|beworben|team bewerb).{0,55}\b(status|rueckmeldung|rückmeldung|antwort|angenommen|abgelehnt|warte)\b|\b(wann|wie lange).{0,35}\b(antwort|rueckmeldung|rückmeldung).{0,25}\b(bewerbung|appy)\b/i,
      text: `Den Status deiner Team-Bewerbung prüfst du direkt im Appy-Bewerbungspanel im EH-Discord. Öffne den Bewerbungskanal und kontrolliere dort deine eingereichte Bewerbung: ${APPY_APPLICATION_URL}`,
      url: APPY_APPLICATION_URL, buttonLabel: 'Appy öffnen'
    },
    {
      intent: 'website_status_panel',
      match: /\b(website|webseite|eh website|website status|seitenstatus)\b.{0,45}\b(status|online|offline|pruefen|prüfen|panel|anzeige)\b|\b(wie funktioniert|wie sehe ich|wo sehe ich).{0,40}\b(website.?status|seitenstatus)\b/i,
      text: 'Der aktuelle Website-Status wird im EH-Discord über das Statuspanel angezeigt. Ein Server-Administrator kann es mit `/status panel` in einem Textkanal einrichten. Das Panel prüft den Website-Health-Endpunkt und aktualisiert seine Anzeige automatisch ungefähr jede Minute.'
    },
    {
      intent: 'site_accessibility',
      match: /\b(website|webseite|seite).{0,45}\b(nicht erreichbar|offline|laedt nicht|lädt nicht|down|kaputt)\b|\b(ist die website|geht die website)\b/i,
      text: `Wenn die Website nicht lädt, aktualisiere die Seite und versuche es in einem privaten Browserfenster. Falls der Fehler bleibt, sende dem Team die genaue URL, Uhrzeit und eine Fehlermeldung. Die Website erreichst du unter ${baseSiteUrl}.`,
      url: baseSiteUrl, buttonLabel: 'Website öffnen'
    },
    {
      intent: 'login_discord_cancelled',
      match: /\b(discord).{0,45}\b(login|anmelden|oauth).{0,40}\b(fehler|abgebrochen|geht nicht|klappt nicht)\b|\b(login|anmelden).{0,35}\b(discord).{0,35}\b(fehler|geht nicht|klappt nicht)\b/i,
      text: `Prüfe, ob du im richtigen Discord-Konto angemeldet bist und ob Pop-ups/Weiterleitungen nicht blockiert werden. Starte die Anmeldung erneut über ${baseSiteUrl}/profile/login. Wenn eine Fehlermeldung erscheint, sende bitte den Wortlaut oder einen Screenshot.`,
      url: `${baseSiteUrl}/profile/login`, buttonLabel: 'Discord-Login öffnen'
    },
    {
      intent: 'support_ticket_attachment',
      match: /\b(screenshot|bild|video|datei|anhang).{0,45}\b(senden|schicken|hochladen|anhaengen|anhängen)\b/i,
      text: 'Du kannst Screenshots und Dateien direkt im Ticket über das Plus-Symbol anhängen. Schwärze vorher Passwörter, E-Mail-Adressen, Tokens und andere private Daten.'
    },
    {
      intent: 'contact_staff',
      match: /\b(teammitglied|supporter|admin|staff).{0,40}\b(kommt|antwortet|melden|erreichen|sprechen)\b|\b(wann).{0,30}\b(team|support).{0,25}\b(antwortet|meldet)\b/i,
      text: 'Dein Ticket ist für das Support-Team sichtbar. Ein Teammitglied übernimmt es, sobald jemand verfügbar ist. Wenn du noch wichtige Informationen oder einen Screenshot hast, kannst du sie direkt hier ergänzen.'
    },
    {
      intent: 'security_credentials',
      match: /\b(passwort|token|client secret|bot token|session secret).{0,45}\b(senden|schicken|teilen|zeigen|posten)\b/i,
      text: 'Bitte sende niemals Passwörter, Bot-Tokens, Client-Secrets oder Session-Secrets in Discord-Tickets. Das Team benötigt diese Zugangsdaten nicht. Falls du einen Token bereits geteilt hast, setze ihn beim jeweiligen Anbieter sofort zurück.'
    },
    {
      intent: 'ingame_live_status',
      match: /\b(ingame|in.?game|spielserver|live.?status|spielerzahl|online.?spieler)\b.{0,55}\b(status|spieler|live|api|anzeigen|aktuell|verbinden|online)\w*\b|\b(wie viele spieler|ist|sind).{0,35}\b(server|ingame).{0,35}\b(online|live|spieler)\b/i,
      text: `Wenn ein Serverbetreiber seine EH-API-privateServerId im Servereintrag hinterlegt hat, zeigen wir den aktuellen Live-Status, Spielerzahl, maximale Plätze und Warteschlange direkt beim Eintrag. Öffne die Serverliste: ${baseSiteUrl}/servers`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'team_application',
      match: /\b(bewerb\w*|teammitglied werden|supporter werden|moderator werden|ins team|team beitreten|mitarbeiter werden)\b/i,
      text: `Team-Bewerbungen laufen ausschließlich über das **Appy-Bewerbungspanel** im EH-Discord. Öffne den Bewerbungskanal und starte dort das Panel: ${APPY_APPLICATION_URL}\n\nBitte beantworte die Fragen direkt in Appy. Den Status einer bereits eingereichten Bewerbung prüfst du ebenfalls in Appy. Eine Bewerbung per Ticket oder Website wird nicht angenommen.`,
      url: APPY_APPLICATION_URL,
      buttonLabel: 'Appy-Bewerbung öffnen'
    },
    {
      intent: 'server_submit',
      match: /^(?!.*\b(wie viele|wieviel|darf ich|zweiten|weiteren)\b)(?:.*\b(server|rp-server|roleplay server|community)\b.{0,60}\b(eintragen|hinzuf(?:ü|ue)gen|werben|werbung|erstellen|listen|vorstellen|submit)\b|.*\b(eintragen|werben|erstellen|vorstellen)\b.{0,60}\b(server|rp-server|roleplay)\b)/i,
      text: `Deinen Notruf-Hamburg-RP-Server kannst du nach dem Discord-Login hier eintragen: ${baseSiteUrl}/submit\n\nFülle die Pflichtfelder aus, prüfe den Server-Code und sende den Antrag ab. Anschließend wird der Eintrag vom Team geprüft.`,
      url: `${baseSiteUrl}/submit`,
      buttonLabel: 'Server eintragen'
    },
    {
      intent: 'server_edit',
      match: /\b(servereintrag\w*|server|eintrag|beschreibung|bild|logo)\b.{0,50}\b(ändern|aendern|ändere|aendere|bearbeiten|bearbeite|editieren|aktualisieren|aktualisiere|korrigieren|korrigiere)\b|(?:^|[^a-z0-9_])(ändern|aendern|ändere|aendere|bearbeiten|bearbeite|editieren|aktualisieren|aktualisiere|korrigieren|korrigiere)\b.{0,50}\b(servereintrag\w*|server|eintrag|beschreibung)\b/i,
      text: `Deine eigenen Server verwaltest du im Profil: ${baseSiteUrl}/profile\n\nÖffne dort deinen Server und wähle „Bearbeiten“. Nach dem Speichern kann eine erneute Prüfung nötig sein.`,
      url: `${baseSiteUrl}/profile`,
      buttonLabel: 'Zum Profil'
    },
    {
      intent: 'server_delete',
      match: /\b(server|servereintrag\w*|eintrag)\b.{0,50}\b(löschen|loeschen|entfernen|zurückziehen|zurueckziehen)\b|\b(löschen|loeschen|entfernen)\b.{0,50}\b(server|servereintrag)\b/i,
      text: 'Wenn du deinen Servereintrag entfernen möchtest, schreibe bitte den Servernamen und ausdrücklich „Servereintrag löschen“ hier ins Ticket. Das Team prüft die Anfrage und entfernt nicht versehentlich den falschen Eintrag.'
    },
    {
      intent: 'server_pending',
      match: /\b(servereintrag\w*|server|eintrag|antrag)\b.{0,50}\b(freigabe|freischaltung|prüfung|pruefung|pending|wartet|warte|status)\b|\b(freigabe|freischaltung|prüfung|pruefung|pending|wartet|warte|status)\b.{0,50}\b(servereintrag\w*|server|eintrag|antrag)\b/i,
      text: 'Neue und geänderte Servereinträge werden vom EH-Team geprüft. Solange dein Eintrag „In Prüfung“ zeigt, musst du ihn nicht erneut absenden. Wenn er ungewöhnlich lange unverändert bleibt, nenne bitte den Servernamen – das Team schaut nach.'
    },
    {
      intent: 'server_rejected',
      match: /\b(server|eintrag|antrag)\b.{0,60}\b(abgelehnt|rejected|nicht freigegeben|nicht angenommen)\b|\b(abgelehnt|rejected)\b.{0,60}\b(server|eintrag|antrag)\b/i,
      text: 'Wenn dein Servereintrag abgelehnt wurde, öffne die Status-/Hinweismeldung in deinem Profil und prüfe den Ablehnungsgrund. Korrigiere die betroffenen Angaben. Falls der Grund unklar ist, sende hier den Servernamen und den angezeigten Hinweis.'
    },
    {
      intent: 'server_code',
      match: /\b(server.?code|private.?server|privater server|roblox.?code|join.?code|beitritts.?code|link zum server)\b/i,
      text: `Der Server-Code steht – sofern vom Betreiber freigegeben – auf der Serverseite: ${baseSiteUrl}/servers\n\nÖffne den passenden Eintrag und nutze die Code-/Beitreten-Funktion. Teile private Codes nicht öffentlich.`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'server_missing',
      match: /\b(server|eintrag|rp-server)\b.{0,50}\b(nicht sichtbar|weg|verschwunden|finde nicht|nicht da|fehlt)\b|\b(nicht sichtbar|verschwunden|fehlt)\b.{0,40}\b(server|eintrag)\b/i,
      text: `Prüfe zuerst, ob du auf der Serverliste den richtigen Filter verwendest: ${baseSiteUrl}/servers\n\nWenn dein Eintrag weiterhin fehlt, nenne bitte den Servernamen und ob er in deinem Profil noch angezeigt wird. Möglicherweise ist er noch in Prüfung oder wurde ausgeblendet.`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'server_rules',
      match: /\b(regeln|richtlinien|voraussetzungen|anforderungen|bedingungen)\b.{0,50}\b(server|eintrag|werbung|eintragen)?\b|\b(server|eintrag)\b.{0,50}\b(regeln|voraussetzungen)\b/i,
      text: 'Bitte trage nur echte Notruf-Hamburg-RP-Communities ein und verwende korrekte, nachvollziehbare Beschreibungen und Server-Codes. Keine fremden Einträge, irreführenden Angaben oder Spam. Bei einem konkreten Ablehnungsgrund hilft dir das Team hier im Ticket.'
    },
    {
      intent: 'login',
      match: /\b(login|anmelden|anmeldung|discord.?login|einloggen|komme nicht rein|zugang zum profil)\b/i,
      text: `Für dein EH-Profil meldest du dich über Discord an: ${baseSiteUrl}/profile/login\n\nNutze den offiziellen Discord-Button und bestätige die Profilfreigabe bei Discord. Eine separate E-Mail-Adresse oder ein EH-Passwort brauchst du nicht.`,
      url: `${baseSiteUrl}/profile/login`,
      buttonLabel: 'Mit Discord anmelden'
    },
    {
      intent: 'email_password',
      match: /\b(e-mail|email|mailadresse|passwort|kennwort|password)\b/i,
      text: 'Neue EH-Profile verwenden Discord OAuth. Die Website fragt dein Discord-Passwort nicht ab und benötigt für die neue Registrierung keine E-Mail-Adresse. Melde dich ausschließlich über den offiziellen Discord-Button an. Teile niemals dein Discord-Passwort oder Bot-Token im Ticket.'
    },
    {
      intent: 'discord_link',
      match: /\b(discord)\b.{0,50}\b(verbinden|verknüpfen|verknuepfen|konto|account|falsch|wechseln)\b|\b(konto|account)\b.{0,40}\b(discord|verbinden|verknüpfen|verknuepfen)\b/i,
      text: `Die Discord-Verknüpfung erfolgt über den Login auf ${baseSiteUrl}/profile/login. Wenn das falsche Discord-Konto verwendet wird, melde dich bei Discord im Browser ab oder öffne den Login in einem privaten Browserfenster.`,
      url: `${baseSiteUrl}/profile/login`,
      buttonLabel: 'Discord-Login öffnen'
    },
    {
      intent: 'support_guild_join',
      match: /\b(support.?server|support.?discord|discord.?server|server.?beitritt|beitreten)\b/i,
      text: 'Der EH-Support-Server kann während des Discord-Logins beigetreten werden, wenn du die angefragte Serverbeitritts-Berechtigung bestätigst. Falls du schon Mitglied bist, ist alles in Ordnung. Wenn es nicht klappt, beschreibe bitte die Meldung, die Discord anzeigt.'
    },
    {
      intent: 'profile',
      match: /\b(profil\w*|mein konto|account|benutzerkonto)\b(?!.*\b(löschen|loeschen|loschen|gelöscht|geloescht|geloscht|entfernen|schließen|schliessen|delete)\b)/i,
      text: `Dein EH-Profil findest du nach dem Discord-Login hier: ${baseSiteUrl}/profile\n\nDort kannst du dein Discord-Konto und deine eingetragenen Server sehen. Wenn etwas fehlt, schreibe bitte dazu, welchen Bereich du meinst.`,
      url: `${baseSiteUrl}/profile`,
      buttonLabel: 'Profil öffnen'
    },
    {
      intent: 'profile_consent',
      match: /\b(profilfreigabe|profilzugriff|konto.?zugriff|konto.?daten|kontoinformationen|profil ansehen|profil anschauen|support.?zugriff)\b/i,
      text: 'Die Profilfreigabe ist freiwillig. Du kannst über die Zustimmungsbuttons im Ticket erlauben oder ablehnen, dass der zuständige Supporter deine EH-Profilinformationen und Servereinträge nur lesend ansieht. Ohne Zustimmung bleibt dein Profil geschützt; normaler Support funktioniert trotzdem.'
    },
    {
      intent: 'profile_delete',
      match: /\b(profil\w*|konto|account)\b.{0,50}\b(löschen|loeschen|loschen|gelöscht|geloescht|geloscht|entfernen|schließen|schliessen|delete)\b|\b(löschen|loeschen|loschen|gelöscht|geloescht|geloscht|delete)\b.{0,50}\b(profil\w*|konto|account)\b/i,
      text: 'Wenn du dein EH-Profil löschen lassen möchtest, schreibe bitte ausdrücklich „Ich möchte mein EH-Profil löschen“ und nenne deinen EH-Benutzernamen. Das Team prüft die Anfrage manuell. Discord-Kontodaten können wir nicht für dich löschen.'
    },
    {
      intent: 'username_change',
      match: /\b(name|username|benutzername|discord name|anzeigename)\b.{0,40}\b(ändern|aendern|wechseln|falsch|aktualisieren)\b/i,
      text: 'Dein angezeigter Discord-Name wird über dein verbundenes Discord-Konto bezogen. Ändere ihn bei Discord und melde dich anschließend erneut auf EH Roleplay an. Falls dein EH-Benutzername davon abweicht, nenne bitte den aktuell angezeigten Namen.'
    },
    {
      intent: 'upvote_how_general',
      match: /^(?!.*\b(wie oft|wie haeufig|wie häufig|wartezeit|12 stunden)\b).*\b(wie kann ich|wie kann man|wo kann ich|wie|wo)\b.{0,70}\b(upvot\w*|vot\w*|abstimm\w*|stimm\w*)\b/i,
      text: `Du kannst einen Server auch ohne EH-Login upvoten (dann gilt das 24-Stunden-Limit):\n1. Öffne ${baseSiteUrl}/servers.\n2. Wähle den Server aus.\n3. Klicke auf der Detailseite auf **Upvote**.\n\nEs gilt ein Limit von einem Upvote alle 24 Stunden; verifizierte Mitglieder des EH-Support-Discords können alle 12 Stunden abstimmen. Das Zeitlimit läuft über einen Browser-Cookie. Für die 12-Stunden-Regel musst du mit deinem EH-Profil angemeldet sein und dein Discord-Konto muss mit dem Support-Server verknüpft/verifiziert sein.`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'vote_cooldown',
      match: /\b(12 stunden|wartezeit|cooldown|noch einmal vot\w*|erneut vot\w*|wie oft|wie haeufig|wie häufig|noch nicht abstimm\w*)\b/i,
      text: 'Auf EH Roleplay gilt regulär ein Limit von einem Upvote alle 24 Stunden pro Browser-Kennung. Wenn du mit deinem EH-Profil angemeldet bist und der Bot deine Mitgliedschaft im EH-Support-Discord bestätigen kann, gilt für dich ein Limit von 12 Stunden. Die Abstimmung wird weiterhin über einen Browser-Cookie gezählt.'
    },
    {
      intent: 'partnership',
      match: /\b(partner|partnerschaft|kooperation|partner werden|zusammenarbeit)\b/i,
      text: `Informationen zu Partnerschaften findest du hier: ${baseSiteUrl}/partners\n\nSchreibe bitte dazu, welche Community du vertrittst und welche Art von Zusammenarbeit du vorschlägst.`,
      url: `${baseSiteUrl}/partners`,
      buttonLabel: 'Partnerschaften öffnen'
    },
    {
      intent: 'report_server',
      match: /\b(melden|report|beschwerde)\b.{0,50}\b(server|community|eintrag|inhaber)\b|\b(server|community|eintrag)\b.{0,50}\b(melden|report|beschwerde)\b/i,
      text: 'Danke für den Hinweis. Nenne bitte den betroffenen Servernamen, beschreibe den Grund und füge nach Möglichkeit Screenshots oder Belege hinzu. Das Team prüft Meldungen manuell.'
    },
    {
      intent: 'bug_report',
      match: /\b(bug|fehler|error|fehlermeldung|kaputt|funktioniert nicht|geht nicht|problem|500|404|absturz|crash)\b/i,
      text: 'Wir helfen dir bei der Fehlersuche. Bitte sende: 1) Was wolltest du tun? 2) Was ist stattdessen passiert? 3) Welche Fehlermeldung erscheint? 4) Auf welchem Gerät/Browser passiert es? Ein Screenshot hilft sehr.'
    },
    {
      intent: 'website_down',
      match: /\b(website|webseite|seite|homepage)\b.{0,50}\b(offline|down|lädt nicht|laedt nicht|nicht erreichbar|weiß|weiss|leer)\b/i,
      text: 'Wenn die Website nicht lädt, probiere zuerst einen Neuladevorgang (Strg+F5) und einen anderen Browser. Sende uns bitte die genaue URL, den Zeitpunkt und einen Screenshot oder Fehlercode. Wenn mehrere Nutzer betroffen sind, gib das bitte an.'
    },
    {
      intent: 'browser_cache',
      match: /\b(cache|cookies|browser|hard refresh|strg.?f5|aktualisieren)\b/i,
      text: 'Bei Darstellungs- oder Loginproblemen hilft oft ein Neuladen mit Strg+F5 oder ein Test in einem privaten Browserfenster. Lösche nicht vorschnell deine Website-Daten, wenn du nicht sicher bist, welche Anmeldung betroffen ist.'
    },
    {
      intent: 'mobile',
      match: /\b(handy|smartphone|mobil|mobile|tablet|iphone|android)\b/i,
      text: 'EH Roleplay ist auch mobil nutzbar. Wenn eine Schaltfläche oder ein Formular auf deinem Handy nicht richtig dargestellt wird, nenne bitte Gerät, Browser und die betroffene Seite und sende einen Screenshot.'
    },
    {
      intent: 'roblox_game',
      match: /\b(notruf hamburg|notruf-hamburg|roblox|ingame|im spiel|spiel)\b.{0,65}\b(problem|fehler|hilfe|geht nicht|funktioniert nicht|sperre|bann|bug|frage|wie|warum)\b|\b(wie|warum|wo|kann ich).{0,45}\b(roblox|notruf hamburg|ingame|im spiel)\b.{0,45}\b(problem|hilfe|funktioniert|geht|server|konto|sperre)\b/i,
      text: 'EH Roleplay ist eine unabhängige Community-Plattform für Notruf Hamburg. Wir können bei Website- und Serverlisten-Problemen helfen, aber keine Roblox-Konten, Spielserver oder Ingame-Sperren direkt verwalten. Beschreibe bitte, ob es um einen Website-Eintrag oder ein Problem im Spiel geht.'
    },
    {
      intent: 'appeal_ban',
      match: /\b(bann|ban|gesperrt|sperre|entsperren|entbannen|blacklist|ausschluss)\b/i,
      text: 'Wenn dein EH-Konto oder ein Servereintrag gesperrt wurde, nenne bitte deinen EH-Benutzernamen, den betroffenen Server (falls vorhanden) und den angezeigten Grund. Das Team prüft Einsprüche manuell; eine Entsperrung kann nicht automatisch zugesagt werden.'
    },
    {
      intent: 'team_application_status',
      match: /\b(appy|team.?bewerbung|bewerbungs.?status|bewerbung abgeschickt|bewerbung gesendet|bewerbung angenommen|bewerbung abgelehnt)\b/i,
      text: `Deine Team-Bewerbung läuft über Appy. Öffne das Bewerbungspanel im EH-Discord-Kanal und prüfe dort, ob du noch Fragen beantworten oder auf eine Rückmeldung warten musst: ${APPY_APPLICATION_URL}\n\nSupport-Tickets können keine Appy-Bewerbungen einreichen oder beschleunigen.`,
      url: APPY_APPLICATION_URL,
      buttonLabel: 'Appy öffnen'
    },
    {
      intent: 'ticket_close',
      match: /\b(ticket)\b.{0,40}\b(schließen|schliessen|beenden|zu machen|zumachen)\b|\b(schließen|schliessen|beenden)\b.{0,30}\b(ticket)\b/i,
      text: 'Du kannst dein Ticket über den Button „Ticket schließen“ schließen. Danach erstellt der Bot ein Transkript, archiviert es im Logkanal und sendet dir eine Abschluss-DM. Falls du noch Hilfe brauchst, warte bitte mit dem Schließen.'
    },
    {
      intent: 'ticket_reopen',
      match: /\b(ticket)\b.{0,40}\b(wieder öffnen|wieder öffnen|öffnen|oeffnen|reaktivieren|wiederaufnehmen)\b/i,
      text: 'Ein geschlossenes Ticket kann nicht wieder geöffnet werden. Erstelle bitte ein neues Ticket und nenne die Nummer des alten Tickets, damit das Team den bisherigen Verlauf zuordnen kann.'
    },
    {
      intent: 'ticket_transcript',
      match: /\b(transkript|protokoll|chatverlauf|ticketverlauf|gesprächsverlauf|gespraechsverlauf)\b/i,
      text: 'Beim Schließen wird ein Texttranskript erstellt, im Ticket-Logkanal archiviert und dir per Discord-DM geschickt. Wenn du keine DM erhältst, prüfe deine Privatsphäre-Einstellungen; das Archiv bleibt im Logkanal erhalten.'
    },
    {
      intent: 'staff_wait',
      match: /\b(ticket|support|team|mitarbeiter|staff)\b.{0,55}\b(wann|warte|wartet|antwort|antworten|meldet|uebernimmt|übernimmt)\w*\b|\b(wann|wie lange).{0,40}\b(ticket|support|team|mitarbeiter)\b.{0,30}\b(antwort|meld|uebernimmt|übernimmt)\w*\b/i,
      text: 'Ein Teammitglied übernimmt dein Ticket, sobald jemand verfügbar ist. Bitte sende alle wichtigen Informationen gesammelt in einer Nachricht und vermeide mehrere identische Nachfragen – so kann das Team schneller helfen.'
    },
    {
      intent: 'attachments',
      match: /\b(screenshot|bild|foto|video|datei|anhang|upload)\b.{0,45}\b(senden|schicken|hochladen|anhaengen|anhang|anhaengen|beifuegen|beifügen|anhaenge|anhänge)\b|\b(wie|wo|womit).{0,40}\b(screenshot|bild|foto|video|datei)\b.{0,35}\b(hochladen|anhaengen|schicken|senden|beifuegen|beifügen)\b|\b(hochladen|anhaengen|beifuegen).{0,35}\b(screenshot|bild|foto|video|datei)\b/i,
      text: 'Du kannst Screenshots oder Dateien direkt im Ticket anhängen. Bitte schwärze vorher Passwörter, Tokens, private Daten und andere vertrauliche Informationen.'
    },
    {
      intent: 'privacy',
      match: /\b(datenschutz|sicherheit|token|geheim)\b|\b(welche|was).{0,35}\b(daten|informationen|profildaten|profilinformationen)\b.{0,35}\b(gespeichert|sehen|lesen|loeschen|loschen|löschen|schutz|zugriff|bekommen)\w*\b|\b(wer).{0,25}\b(meine daten|profildaten|profilinformationen|informationen)\b.{0,25}\b(sehen|lesen|bekommen)\w*\b/i,
      text: 'Bitte sende niemals Passwörter, Discord-Bot-Tokens, Client-Secrets oder andere Zugangsdaten ins Ticket. Support-Transkripte werden im ausgewählten Ticket-Logkanal und in der Website-Datenbank gespeichert. Profilzugriff erfolgt nur nach deiner ausdrücklichen Zustimmung.'
    },
    {
      intent: 'donation_payment',
      match: /\b(spende|donation|zahlung|bezahlen|kosten|preis|premium|abo|abonnement)\b.{0,45}\b(website|eh|plattform|funktion|konto|server|abo|premium)\b|\b(was kostet|muss ich bezahlen|ist .* kostenlos|ist .* kostenpflichtig|gibt es .* kosten)\b/i,
      text: 'Wenn es um eine Zahlung, Spende oder Kosten geht, beschreibe bitte genau, welche Funktion oder welcher Betrag gemeint ist. Teile keine vollständigen Zahlungsdaten oder Kartennummern im Ticket.'
    },
    {
      intent: 'hello',
      match: /^\s*(hallo|hey|hi|moin|servus|guten tag|guten morgen|guten abend|yo)\s*[!.?]*\s*$/i,
      text: 'Moin! 👋 Dein Ticket ist offen. Schreib am besten direkt, wobei du Hilfe brauchst – gerne mit Servernamen oder Screenshot.'
    },
    {
      intent: 'thanks',
      match: /^\s*(danke|dankeschön|dankeschoen|thx|thanks|perfekt|hat geklappt|funktioniert jetzt)[!.?\s]*$/i,
      text: 'Sehr gerne! 😊 Wenn dein Anliegen erledigt ist, kannst du das Ticket über „Ticket schließen“ beenden. Das Transkript wird anschließend archiviert.'
    },
    {
      intent: 'comment_how_general',
      match: /\b(wie kann ich|wie kann man|wo kann ich|wo schreibe ich|wie schreibe ich|wie veroeffentliche ich|wie veröffentliche ich)\b.{0,55}\b(kommentar\w*|komment\w*)\b|\b(kommentar\w*|komment\w*)\b.{0,55}\b(schreiben|verfassen|posten|veroeffentlichen|veröffentlichen)\b/i,
      text: `Kommentare schreibst du auf der Detailseite eines Servers: ${baseSiteUrl}/servers\n\nMelde dich zuerst mit Discord an, öffne einen Server und nutze im Bereich „Community“ das Kommentarfeld. Danach auf „Kommentar veröffentlichen“ klicken.`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'upvote_explain',
      match: /\b(was sind|wofuer|wofür|bedeut\w*|erklaer\w*|erklär\w*)\b.{0,45}\b(upvote\w*|votes?|stimmen)\b|\b(upvote\w*|votes?)\b.{0,45}\b(was|bedeut\w*|funktion)\b/i,
      text: `Ein Upvote ist eine positive Stimme für einen gelisteten Server. Die Anzahl wird auf der Serverseite angezeigt und fließt in die Sichtbarkeit bzw. Ranglisten ein. Du kannst einen Upvote über die Detailseite abgeben: ${baseSiteUrl}/servers. Das Limit beträgt regulär einen Upvote alle 24 Stunden. Wenn du angemeldet bist und deine Mitgliedschaft im EH-Support-Discord verifiziert wird, gilt für dich ein Limit von 12 Stunden. Die Abstimmung selbst bleibt an deinen Browser-Cookie gebunden.`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'server_edit_cooldown_general',
      match: /\b(2 stunden|zwei stunden|bearbeitungssperre|bearbeitungszeit|wann wieder bearbeiten|server aendern|server ändern)\b/i,
      text: `Nach dem Bearbeiten eines Servereintrags gilt eine Wartezeit von 2 Stunden bis zur nächsten Änderung. Den Eintrag findest du in deinem Profil: ${baseSiteUrl}/profile`,
      url: `${baseSiteUrl}/profile`,
      buttonLabel: 'Zum Profil'
    },
    {
      intent: 'server_owner_limit',
      match: /\b(wie viele|wieviel|darf ich|kann ich).{0,35}\b(server|servereintraege|servereinträge)\b|\b(zweiten|zweiter|noch einen|weiteren|mehrere)\b.{0,30}\b(eigenen )?server\b.{0,25}\b(eintragen|hinzufuegen|hinzufügen|besitzen|erstellen)\w*\b/i,
      text: `Die aktuelle Profiloberfläche ist auf einen eigenen Servereintrag pro Profil ausgelegt. Falls du einen weiteren Eintrag benötigst, beschreibe bitte im Ticket deinen EH-Benutzernamen und den Grund.`,
      url: `${baseSiteUrl}/profile`,
      buttonLabel: 'Zum Profil'
    },
    {
      intent: 'server_visibility_general',
      match: /\b(warum|wieso|weshalb)\b.{0,50}\b(server|eintrag)\b.{0,40}\b(nicht sichtbar|nicht da|weg|verschwunden|finde nicht)\b/i,
      text: `Ein neuer Server erscheint erst nach der Prüfung und Freigabe in der öffentlichen Liste. Prüfe deinen Status im Profil: ${baseSiteUrl}/profile. Bei „In Prüfung“ wartet der Eintrag noch auf das Team; bei „Abgelehnt“ beachte bitte den angezeigten Hinweis.`,
      url: `${baseSiteUrl}/profile`,
      buttonLabel: 'Status im Profil prüfen'
    },
    {
      intent: 'server_images',
      match: /\b(bild|bilder|logo|banner|titelbild|serverbild|avatar)\b.{0,35}\b(aender|ändern|wechsel|hochladen|hinzufuegen|hinzufügen)\b|\b(aender|ändern|wechsel|hochladen)\b.{0,35}\b(bild|logo|banner)\b/i,
      text: 'Bilder und Logos können derzeit nicht direkt über die Profil-Bearbeiten-Funktion geändert werden. Schreibe bitte den Servernamen und welches Bild ersetzt werden soll in dieses Ticket. Das Team prüft, welche Änderung möglich ist.'
    },
    {
      intent: 'server_tags',
      match: /\b(tag|rp.?stil|hardcore|midcore|lowcore|vc only|vc chat|chat only)\b.{0,45}\b(server|eintrag|profil|auswaehl|auswähl|aender|änder|setzen)\w*\b|\b(wie|wo).{0,35}\b(rp.?stil|kommunikation|tags?)\b/i,
      text: `RP-Stil und Kommunikationsart werden beim Eintragen oder Bearbeiten des Servers ausgewählt. Öffne dafür dein Profil und wähle den Server aus: ${baseSiteUrl}/profile`,
      url: `${baseSiteUrl}/profile`,
      buttonLabel: 'Profil öffnen'
    },
    {
      intent: 'registration',
      match: /\b(konto erstellen|profil erstellen|registrier\w*|account erstellen|neu anmelden|erstes mal anmelden)\b/i,
      text: `Ein EH-Profil wird über Discord erstellt. Öffne ${baseSiteUrl}/profile/login und wähle „Mit Discord anmelden“. Eine separate E-Mail-Adresse oder ein zusätzliches EH-Passwort ist nicht erforderlich.`,
      url: `${baseSiteUrl}/profile/login`,
      buttonLabel: 'Mit Discord starten'
    },
    {
      intent: 'server_detail',
      match: /\b(serverseite|detailseite|server details|serverinformationen|server infos|serverinfo)\b/i,
      text: `Alle gelisteten Server findest du hier: ${baseSiteUrl}/servers. Klicke auf einen Server, um Beschreibung, Status, Upvotes und Ingame-Status zu öffnen.`,
      url: `${baseSiteUrl}/servers`,
      buttonLabel: 'Serverliste öffnen'
    },
    {
      intent: 'upvote_cookie',
      match: /\b(cookie|browserkennung|browser kennung|geraet|gerät)\b.{0,45}\b(upvote|vote|abstimm\w*)\b|\b(upvote|vote)\b.{0,45}\b(cookie|browser)\b/i,
      text: 'Das Upvote-Zeitlimit wird anhand eines zufälligen Browser-Cookies geführt. Wenn du während des Votes eingeloggt bist, kann der Vote zusätzlich deinem EH-Konto für die optionale DM-Erinnerung zugeordnet werden. Ohne Login bleibt er anonym. Das Löschen von Cookies kann die Browser-Kennung ändern und ist kein zuverlässiger Schutz vor Mehrfachabstimmungen.'
    },
    {
      intent: 'profile_data',
      match: /\b(welche daten|was speichert|was wisst|welche information)\b.{0,40}\b(profil|konto|eh)\b/i,
      text: 'Dein EH-Profil speichert unter anderem deinen EH-Benutzernamen, die Discord-Verknüpfung und das Erstellungsdatum. Bei Servereinträgen speichert die Plattform Name, Beschreibung, Status und öffentliche Statistiken. Passwörter und Discord-Tokens werden dem Support-Bot nicht angezeigt.'
    },
    {
      intent: 'upvote_issue',
      match: /\b(upvote\w*|vot\w*|abstimm\w*)\b.{0,45}\b(geht nicht|funktioniert nicht|fehler|klappt nicht|nicht moeglich|nicht möglich)\b|\b(geht nicht|funktioniert nicht|fehler|klappt nicht)\b.{0,45}\b(upvote\w*|vot\w*|abstimm\w*)\b/i,
      text: 'Wenn ein Upvote nicht funktioniert, prüfe zuerst, ob du in den letzten 24 Stunden (oder als verifiziertes EH-Support-Mitglied in den letzten 12 Stunden) bereits über denselben Browser abgestimmt hast. Lade die Seite neu und öffne die Detailseite des Servers erneut. Wenn eine Fehlermeldung erscheint, sende bitte einen Screenshot.'
    },
    {
      intent: 'comment_issue',
      match: /\b(kommentar\w*|komment\w*)\b.{0,45}\b(geht nicht|funktioniert nicht|fehler|weg|nicht sichtbar)\b/i,
      text: 'Zum Kommentieren musst du mit deinem EH-Profil angemeldet sein. Prüfe, ob du eingeloggt bist und ob der Kommentar unter der richtigen Serverseite veröffentlicht wurde. Sende uns bei einem Fehler bitte den Servernamen und einen Screenshot.'
    },
    {
      intent: 'profile_not_found',
      match: /\b(profil|konto|account)\b.{0,40}\b(nicht gefunden|nicht erkannt|fehlt|weg|verschwunden)\b/i,
      text: `Melde dich zuerst mit demselben Discord-Konto an, mit dem du dein EH-Profil erstellt hast: ${baseSiteUrl}/profile/login. Wenn du danach weiterhin ein leeres Profil siehst, schreibe hier deinen Discord-Nutzernamen und einen Screenshot – keine Tokens oder Passwörter.`,
      url: `${baseSiteUrl}/profile/login`,
      buttonLabel: 'Discord-Login öffnen'
    },
    {
      intent: 'status_meaning',
      match: /\b(was bedeutet|bedeutet|status)\b.{0,40}\b(in pruefung|in prüfung|pending|freigegeben|abgelehnt|ausgeblendet)\b/i,
      text: '„In Prüfung“ bedeutet, dass das Team den Eintrag noch kontrolliert. „Freigegeben“ bedeutet, dass der Server veröffentlicht werden kann. „Abgelehnt“ bedeutet, dass Angaben korrigiert werden müssen; prüfe dafür den Hinweis in deinem Profil. „Ausgeblendet“ bedeutet, dass der Eintrag aktuell nicht öffentlich angezeigt wird.'
    },
  ];

  function findAutoReply(content, ticket, accountContext = null, previousIntent = null) {
    const normalized = String(content || '').trim();
    const contextual = buildContextualFollowUp(normalized, previousIntent, baseSiteUrl, APPY_APPLICATION_URL);
    if (contextual) return contextual;
    const personalized = personalizedAccountReply(normalized, ticket, accountContext);
    if (personalized) return personalized;
    const normalizedForMatching = normalizeSupportText(normalized);
    const matched = autoReplies.find(item => item.match.test(normalized) || item.match.test(normalizedForMatching));
    if (matched) return matched;
    // Unknown or ambiguous messages are intentionally left unanswered; the human support team still sees them.
    return null;
  }

  async function inferPreviousIntentFromHistory(message, ticket, accountContext) {
    const key = `${ticket.guild_id}:${ticket.channel_id}:${ticket.user_id}`;
    const cached = ticketConversationContexts.get(key);
    if (cached && Date.now() - cached.at < 20 * 60 * 1000) return cached.intent;
    const history = await message.channel.messages.fetch({ limit: 20, before: message.id }).catch(() => null);
    if (!history) return null;
    const previous = [...history.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    for (const prior of previous) {
      if (prior.createdTimestamp && Date.now() - prior.createdTimestamp > 20 * 60 * 1000) break;
      if (prior.author?.id !== ticket.user_id || prior.author?.bot || prior.webhookId) continue;
      const priorText = String(prior.content || '').trim();
      if (!priorText) continue;
      const priorResponse = findAutoReply(priorText, ticket, accountContext, null);
      if (priorResponse?.intent && !priorResponse.intent.startsWith('account_consent_required')) {
        ticketConversationContexts.set(key, { intent: priorResponse.contextIntent || priorResponse.intent, at: prior.createdTimestamp || Date.now() });
        return priorResponse.contextIntent || priorResponse.intent;
      }
    }
    return null;
  }

  client.once(Events.ClientReady, async readyClient => {
    setState({ status: 'online', username: readyClient.user.tag, error: null });
    readyClient.user.setPresence({
      activities: [{ name: 'EH Roleplay Support', type: ActivityType.Watching }],
      status: 'online'
    });
    try {
      const rest = new REST({ version: '10' }).setToken(token);
      await rest.put(Routes.applicationGuildCommands(applicationId || readyClient.user.id, supportGuildId), {
        body: [{
          name: 'ticket-setup',
          description: 'Richtet das Ticket-Panel und den Transkript-Logkanal ein.',
          default_member_permissions: PermissionsBitField.Flags.ManageGuild.toString(),
          options: [{
            type: 7,
            name: 'log_channel',
            description: 'Textkanal für Ticket-Logs und Transkript-Archive',
            required: true,
            channel_types: [0]
          }]
        }, {
          name: 'top10',
          description: 'Zeigt die zehn EH-Roleplay-Server mit den meisten Upvotes.'
        }, {
          name: 'serverstatus',
          description: 'Zeigt den aktuellen Ingame-Live-Status eines EH-Roleplay-Servers.',
          options: [{ type: 3, name: 'server', description: 'Name oder EH-Server-ID', required: true }]
        }, {
          name: 'status',
          description: 'Verwaltet das automatische EH-Website-Statuspanel.',
          default_member_permissions: PermissionsBitField.Flags.ManageGuild.toString(),
          options: [{ type: 1, name: 'panel', description: 'Sendet oder aktualisiert das automatische Website-Statuspanel.', options: [{ type: 7, name: 'channel', description: 'Textkanal für das Statuspanel (optional)', required: false, channel_types: [0] }] }]
        }, {
          name: 'premium',
          description: 'Öffnet die Premium-Code-Verwaltung für Support-Admins.'
        }]
      });
      // /upvote and /eh-server are global so they work in partner guilds too.
      // Keep other global commands from the same Discord application intact.
      const globalRoute = Routes.applicationCommands(applicationId || readyClient.user.id);
      const remoteGlobal = await rest.get(globalRoute).catch(() => []);
      const preserveGlobal = Array.isArray(remoteGlobal)
        ? remoteGlobal.filter(command => !['upvote', 'eh-server', 'premium'].includes(command.name)).map(({ id, application_id, version, ...command }) => command)
        : [];
      await rest.put(globalRoute, { body: [
        ...preserveGlobal,
        { name: 'upvote', description: 'Gibt dem EH-Server, der mit diesem Discord verbunden ist, einen Upvote.', dm_permission: false },
        { name: 'eh-server', description: 'Zeigt den EH-Servereintrag, der mit diesem Discord verbunden ist.', dm_permission: false }
      ] });

      // On reconnect, reconcile pending/connected mappings with the bot's real guild cache.
      for (const link of db.prepare("SELECT guild_id,status FROM server_discord_integrations").all()) {
        const guild = readyClient.guilds.cache.get(String(link.guild_id));
        if (guild) {
          db.prepare("UPDATE server_discord_integrations SET status='connected',guild_name=?,connected_at=COALESCE(connected_at,CURRENT_TIMESTAMP),last_verified_at=CURRENT_TIMESTAMP,last_error=NULL WHERE guild_id=?").run(guild.name, guild.id);
        } else if (link.status === 'connected') {
          db.prepare("UPDATE server_discord_integrations SET status='disconnected',last_error='Bot ist aktuell nicht mehr Mitglied dieses Discord-Servers',last_verified_at=CURRENT_TIMESTAMP WHERE guild_id=?").run(link.guild_id);
        }
      }

      console.info(`[support-bot] Online als ${readyClient.user.tag}; Support- und Partner-Commands registriert.`);
      if (statusPanelRefreshTimer) clearInterval(statusPanelRefreshTimer);
      statusPanelRefreshTimer = setInterval(() => { void refreshStoredStatusPanel(); }, 60 * 1000);
      statusPanelRefreshTimer.unref?.();
      void refreshStoredStatusPanel();
      if (premiumRoleSyncTimer) clearInterval(premiumRoleSyncTimer);
      void syncPremiumDiscordRoles();
      premiumRoleSyncTimer = setInterval(() => { void syncPremiumDiscordRoles(); }, 60 * 1000);
      premiumRoleSyncTimer.unref?.();
    } catch (error) {
      console.error('[support-bot] Slash-Command konnte nicht registriert werden:', error.message);
      setState({ status: 'online', username: readyClient.user.tag, error: 'slash_command_registration_failed' });
    }
  });

  client.on(Events.InteractionCreate, async interaction => {
    try {
      if (interaction.isChatInputCommand() && interaction.commandName === 'upvote') {
        if (!interaction.inGuild() || !interaction.guildId) return interaction.reply({ content: 'Der Befehl funktioniert nur in einem Discord-Server.', flags: MessageFlags.Ephemeral });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const result = await castGuildUpvote(interaction.guildId, interaction.user.id);
        if (!result?.ok) {
          const messages = {
            not_linked: 'Dieser Discord-Server ist noch nicht mit einem EH-Roleplay-Server verbunden. Der Serverbesitzer kann die Verbindung in seinem EH-Profil einrichten.',
            not_approved: 'Der verknüpfte EH-Server ist noch nicht freigegeben. Upvotes sind erst nach der Veröffentlichung möglich.',
            storage_error: 'Der Upvote konnte gerade nicht gespeichert werden. Bitte versuche es später erneut.',
            not_configured: 'Das Upvote-System ist momentan nicht verfügbar.'
          };
          if (result?.code === 'cooldown') {
            const hours = Math.floor(result.remaining / 3600);
            const minutes = Math.ceil((result.remaining % 3600) / 60);
            return interaction.editReply(`⏳ Du hast bereits abgestimmt. Dein nächster Upvote ist in **${hours} Std. ${minutes} Min.** wieder verfügbar.`);
          }
          return interaction.editReply(messages[result?.code] || 'Der Upvote konnte nicht ausgeführt werden.');
        }
        const cooldownHours = Math.round(result.cooldownSeconds / 3600);
        const embed = new EmbedBuilder()
          .setColor(0x2f9d79)
          .setTitle('Upvote gespeichert!')
          .setDescription(`Danke! Dein Discord hat **${result.serverName}** einen Upvote gegeben.`)
          .addFields({ name: 'Neue Upvotes', value: String(result.votes), inline: true }, { name: 'Nächster Upvote', value: `In ${cooldownHours} Stunden`, inline: true })
          .setURL(`${baseSiteUrl}/server/${result.serverId}`)
          .setFooter({ text: 'EH Roleplay · Community Upvote' })
          .setTimestamp();
        return interaction.editReply({ embeds: [embed] });
      }

      if (interaction.isChatInputCommand() && interaction.commandName === 'eh-server') {
        if (!interaction.inGuild() || !interaction.guildId) return interaction.reply({ content: 'Der Befehl funktioniert nur in einem Discord-Server.', flags: MessageFlags.Ephemeral });
        const row = db.prepare(`SELECT s.id,s.name,s.description,s.votes,s.status,s.ingame_server_id,i.status AS integration_status
          FROM server_discord_integrations i JOIN servers s ON s.id=i.server_id WHERE i.guild_id=? LIMIT 1`).get(interaction.guildId);
        if (!row || row.integration_status !== 'connected') return interaction.reply({ content: 'Dieser Discord-Server ist noch nicht mit einem EH-Servereintrag verbunden.', flags: MessageFlags.Ephemeral });
        const live = ehGameApi.get(row.ingame_server_id);
        const embed = new EmbedBuilder().setColor(row.status === 'approved' ? 0x2f9d79 : 0xf0b44d).setTitle(row.name)
          .setDescription(row.status === 'approved' ? row.description.slice(0, 900) : 'Der EH-Eintrag wartet noch auf Freigabe.')
          .addFields({ name: 'Upvotes', value: String(row.votes), inline: true }, { name: 'EH-Status', value: row.status === 'approved' ? 'Freigegeben' : row.status, inline: true }, { name: 'Ingame', value: live ? `${live.currentPlayers ?? '?'} / ${live.maxPlayers ?? '?'} Spieler${live.full ? ' · Voll' : ' · Online'}` : 'Keine Live-Verknüpfung', inline: true })
          .setURL(`${baseSiteUrl}/server/${row.id}`).setFooter({ text: 'EH Roleplay · Verknüpfter Server' });
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }

      if (interaction.isChatInputCommand() && interaction.commandName === 'status' && interaction.options.getSubcommand() === 'panel') {
        return publishWebsiteStatusPanel(interaction);
      }
      if (interaction.isChatInputCommand() && interaction.commandName === 'premium') {
        return showPremiumPanel(interaction);
      }
      if (interaction.isChatInputCommand() && interaction.commandName === 'top10') {
        const top = db.prepare("SELECT id,name,votes,ingame_server_id FROM servers WHERE status='approved' ORDER BY votes DESC,created_at ASC LIMIT 10").all();
        if (!top.length) return interaction.reply({ content: 'Aktuell sind noch keine freigegebenen Server gelistet.', ephemeral: true });
        const lines = top.map((row, index) => {
          const live = ehGameApi.get(row.ingame_server_id);
          const liveText = live ? ` · ${live.full ? 'Voll' : 'Online'} ${live.currentPlayers ?? '?'}/${live.maxPlayers ?? '?'}` : '';
          return `**${index + 1}. [${row.name}](${baseSiteUrl}/server/${row.id})** — ▲ ${row.votes}${liveText}`;
        });
        const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('EH Roleplay · Top 10').setDescription(lines.join('\n')).setFooter({ text: 'Sortiert nach aktuellen Gesamt-Upvotes' }).setTimestamp();
        return interaction.reply({ embeds: [embed] });
      }
      if (interaction.isChatInputCommand() && interaction.commandName === 'serverstatus') {
        const query = interaction.options.getString('server', true).trim();
        const numericId = /^\d+$/.test(query) ? Number(query) : -1;
        const row = numericId > 0
          ? db.prepare("SELECT id,name,ingame_server_id FROM servers WHERE id=? AND status='approved'").get(numericId)
          : db.prepare("SELECT id,name,ingame_server_id FROM servers WHERE status='approved' AND name LIKE ? ORDER BY votes DESC LIMIT 1").get(`%${query.slice(0,70)}%`);
        if (!row) return interaction.reply({ content: 'Ich finde keinen freigegebenen EH-Server mit diesem Namen oder dieser ID.', ephemeral: true });
        const live = ehGameApi.get(row.ingame_server_id);
        const detail = !row.ingame_server_id ? 'Für diesen EH-Eintrag ist keine Ingame-ID verknüpft.' : !live ? 'Der verknüpfte Ingame-Server wird aktuell nicht in der öffentlichen EH-Live-Liste gefunden.' : `**${live.full ? 'Voll' : 'Online'}** · ${live.currentPlayers ?? '?'} / ${live.maxPlayers ?? '?'} Spieler · Warteschlange: ${live.queueLength}`;
        const embed = new EmbedBuilder().setColor(live ? (live.full ? 0xf0b44d : 0x37b987) : 0x687386).setTitle(`Live-Status · ${row.name}`).setDescription(detail).setURL(`${baseSiteUrl}/server/${row.id}`).setTimestamp();
        return interaction.reply({ embeds: [embed] });
      }

      if (interaction.isChatInputCommand() && interaction.commandName === 'ticket-setup') {
        if (interaction.guildId !== supportGuildId || !interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
          return interaction.reply({ content: 'Nur Server-Administratoren können das Ticket-Panel einrichten.', ephemeral: true });
        }
        const selectedLogChannel = interaction.options.getChannel('log_channel');
        if (!selectedLogChannel || selectedLogChannel.guildId !== interaction.guildId || selectedLogChannel.type !== ChannelType.GuildText) {
          return interaction.reply({ content: 'Bitte wähle einen normalen Textkanal dieses Servers als Logkanal aus.', ephemeral: true });
        }
        const botPermissions = selectedLogChannel.permissionsFor(client.user);
        if (!botPermissions?.has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AttachFiles, PermissionsBitField.Flags.EmbedLinks])) {
          return interaction.reply({ content: 'Der Bot benötigt im ausgewählten Logkanal die Rechte „Kanal ansehen“, „Nachrichten senden“, „Dateien anhängen“ und „Links einbetten“.', ephemeral: true });
        }
        db.prepare(`INSERT INTO support_bot_config(guild_id,log_channel_id,updated_by,updated_at)
          VALUES(?,?,?,CURRENT_TIMESTAMP)
          ON CONFLICT(guild_id) DO UPDATE SET log_channel_id=excluded.log_channel_id,
            updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`)
          .run(supportGuildId, selectedLogChannel.id, interaction.user.id);
        activeLogChannelId = selectedLogChannel.id;

        const createRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('eh_ticket_create').setLabel('Support-Ticket erstellen').setStyle(ButtonStyle.Primary)
        );
        const panel = new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle('EH Roleplay · Support')
          .setDescription('Du brauchst Hilfe? Erstelle mit einem Klick ein privates Ticket. Nur du und das Support-Team können den Kanal sehen.')
          .setFooter({ text: 'EH Roleplay Support' });
        await interaction.channel.send({ embeds: [panel], components: [createRow] });
        return interaction.reply({ content: `Ticket-Panel wurde hier veröffentlicht. Ticket-Logs und Transkripte werden in ${selectedLogChannel} gespeichert.`, ephemeral: true });
      }

      if (interaction.isModalSubmit() && interaction.customId === 'eh_premium_create_modal') {
        return createPremiumCodeFromModal(interaction);
      }
      if (interaction.isStringSelectMenu() && interaction.customId === 'eh_premium_delete_select') {
        return revokeSelectedPremiumCode(interaction);
      }
      if (!interaction.isButton()) return;
      const customId = interaction.customId;
      if (customId === 'eh_premium_create') return openPremiumCreateModal(interaction);
      if (customId === 'eh_premium_delete') return showPremiumDeleteSelect(interaction);
      if (customId === 'eh_premium_list') return showActivePremiumCodes(interaction);
      if (customId === 'eh_ticket_create') return createTicket(interaction);
      if (customId === 'eh_ticket_claim') return claimTicket(interaction, false);
      if (customId === 'eh_ticket_unclaim') return claimTicket(interaction, true);
      if (customId === 'eh_ticket_close') return closeTicket(interaction);
      if (customId === 'eh_profile_request') return requestProfileAccess(interaction);
      if (customId === 'eh_profile_view') return viewConsentedProfile(interaction);
      if (customId.startsWith('eh_initial_profile_approve:')) return decideProfileAccess(interaction, Number(customId.split(':')[1]), true);
      if (customId.startsWith('eh_initial_profile_deny:')) return decideProfileAccess(interaction, Number(customId.split(':')[1]), false);
      if (customId === 'eh_support_login_link') return createSupportLoginLink(interaction);
      if (customId.startsWith('eh_profile_approve:')) return decideProfileAccess(interaction, Number(customId.split(':')[1]), true);
      if (customId.startsWith('eh_profile_deny:')) return decideProfileAccess(interaction, Number(customId.split(':')[1]), false);
      if (customId.startsWith('eh_profile_revoke:')) return revokeProfileAccess(interaction, Number(customId.split(':')[1]));
    } catch (error) {
      console.error('[support-bot] Interaktion fehlgeschlagen:', error);
      const message = 'Das hat leider nicht funktioniert. Bitte versuche es erneut oder kontaktiere das Team.';
      if (interaction.deferred || interaction.replied) await interaction.followUp({ content: message, ephemeral: true }).catch(() => {});
      else await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
    }
  });

  if (enableAutoReplies) {
    client.on(Events.MessageCreate, async message => {
      // Hard boundary: FAQ replies only ever process ordinary messages from the ticket creator
      // in an open ticket of the configured support guild. Staff, bots, webhooks and public chat
      // are ignored before any text matching happens.
      if (!message.guild || message.guild.id !== supportGuildId || message.author.bot || message.webhookId) return;
      const ticket = db.prepare("SELECT * FROM support_tickets WHERE guild_id=? AND channel_id=? AND status='open'")
        .get(supportGuildId, message.channel.id);
      if (!ticket || message.author.id !== ticket.user_id) return;

      const content = String(message.content || '').trim();
      // Keep silent for attachment-only or empty messages; the staff team can still inspect the upload.
      if (!content) return;
      // Personal account information is loaded only while this ticket has an active, explicit consent.
      // The context deliberately excludes password hashes, email addresses, Discord tokens and private server codes.
      const accountContext = loadConsentedAccountContext(ticket);
      const contextKey = `${ticket.guild_id}:${ticket.channel_id}:${ticket.user_id}`;
      const previousIntent = await inferPreviousIntentFromHistory(message, ticket, accountContext);
      const response = findAutoReply(content, ticket, accountContext, previousIntent);
      if (!response) return;

      const now = Date.now();
      const cooldownKey = `${message.channel.id}:${message.author.id}:${response.intent}`;
      const lastReply = replyCooldowns.get(cooldownKey) || 0;
      const cooldownMs = 7000;
      if (now - lastReply < cooldownMs) return;
      replyCooldowns.set(cooldownKey, now);
      if (replyCooldowns.size > 3000) {
        for (const [key, time] of replyCooldowns) if (now - time > 10 * 60 * 1000) replyCooldowns.delete(key);
      }

      await message.channel.sendTyping().catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 850));
      const components = response.url
        ? [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel(response.buttonLabel || 'Öffnen').setStyle(ButtonStyle.Link).setURL(response.url)
          )]
        : [];
      const sent = await message.reply({
        content: response.text,
        components,
        allowedMentions: { repliedUser: false, parse: [] }
      }).catch(error => {
        console.warn('[support-bot] Auto-Antwort fehlgeschlagen:', error.message);
        return null;
      });
      if (sent) {
        ticketConversationContexts.set(contextKey, {
          intent: response.contextIntent || response.intent,
          at: Date.now(),
          lastUserMessageId: message.id,
          lastBotMessageId: sent.id
        });
        if (ticketConversationContexts.size > 2000) {
          for (const [key, value] of ticketConversationContexts) {
            if (Date.now() - value.at > 60 * 60 * 1000) ticketConversationContexts.delete(key);
          }
        }
      }
    });
  }

  client.on(Events.ShardDisconnect, () => setState({ status: 'offline' }));
  client.on(Events.ShardReconnecting, () => setState({ status: 'connecting' }));
  client.on(Events.ShardReady, () => setState({ status: 'online', error: null }));
  client.on(Events.Error, error => {
    console.error('[support-bot] Discord-Client-Fehler:', error.message);
    setState({ status: 'error', error: error.message });
  });

  setState({ status: 'connecting' });
  client.login(token).catch(error => {
    console.error('[support-bot] Login fehlgeschlagen:', error.message);
    setState({ status: 'error', error: error.message });
  });

  return {
    state,
    isInGuild: guildId => client.guilds.cache.has(String(guildId || '')),
    getGuild: guildId => client.guilds.cache.get(String(guildId || '')) || null,
    destroy: async () => {
      if (statusPanelRefreshTimer) clearInterval(statusPanelRefreshTimer);
      if (premiumRoleSyncTimer) clearInterval(premiumRoleSyncTimer);
      try { client.destroy(); } catch (_) {}
    }
  };
}

module.exports = { startSupportBot };
