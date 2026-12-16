/**
 * Minimal fakes for Host unit tests.
 *
 * They deliberately model only the surface Skydive-lite touches (ctx.get, ctx.on,
 * ctx.inject, ctx.effect, and the tools/commands/skills registries), so the
 * tests can prove wiring and behaviour without booting DSH.
 */

/** Build a fake Host context shared by `apply` tests. */
export function createHostHarness({
  cuaEnabled = false,
  provider = null,
  systemInputBlocked = true,
  programRuntime = false,
  withTools = true,
  withCommands = true,
  withSkills = true,
  visibleTools = [],
} = {}) {
  const registrations = { tools: [], commands: [], skills: [], listeners: new Map(), warnings: [] }
  const services = new Map()
  if (cuaEnabled) services.set('cuaEnabled', true)
  services.set('config', {
    resolveConfigByPackage(packageName) {
      if (packageName !== '@deepseek-ai/dsh-cua') return undefined
      return { enabled: { get: () => cuaEnabled } }
    },
  })
  services.set('settings', {
    describe: () => [{ ns: 'ui-cua', value: { enabled: cuaEnabled, blockSystemInput: true } }],
  })
  if (provider !== null) services.set('computerUse', { providerName: provider })
  if (systemInputBlocked !== null) services.set('cuaInputPreference', { blocked: { get: () => systemInputBlocked } })
  if (programRuntime) services.set('cuaPrograms', {})
  if (withTools) {
    services.set('tools', {
      register(tool) {
        registrations.tools.push(tool)
        return () => {}
      },
      get(name) {
        return visibleTools.includes(name) ? { name } : undefined
      },
    })
  }
  if (withCommands) {
    services.set('commands', {
      register(command) {
        registrations.commands.push(command)
        return () => {}
      },
    })
  }
  if (withSkills) {
    services.set('skills', {
      register(skill) {
        registrations.skills.push(skill)
        return () => {}
      },
    })
  }

  const listeners = registrations.listeners
  const ctx = {
    logger: { warn(message) { registrations.warnings.push(String(message)) } },
    get(name) {
      return services.get(name)
    },
    on(name, listener) {
      const list = listeners.get(name) ?? []
      list.push(listener)
      listeners.set(name, list)
      return () => {}
    },
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject(deps, callback) {
      if (!deps.every((name) => services.has(name))) return { dispose() {} }
      const scope = {
        logger: ctx.logger,
        get: (name) => services.get(name),
        tools: services.get('tools'),
        commands: services.get('commands'),
        skills: services.get('skills'),
        on: ctx.on.bind(ctx),
        effect: ctx.effect.bind(ctx),
      }
      callback(scope)
      return { dispose() {} }
    },
  }
  registrations.emit = (name, ...args) => {
    for (const listener of listeners.get(name) ?? []) listener(...args)
  }
  registrations.services = services
  return { ctx, registrations }
}

/** Fake settings service for `detectLanguage`. */
export function settingsWith(descriptors) {
  return { describe: () => descriptors }
}
