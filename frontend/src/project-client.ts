import { fetchModuleCatalog } from "./modules/transport"
import {
  consoleObservationKinds,
  reportConsoleObservation,
  type ConsoleObservationKind,
  type ConsoleObservationOutcome,
  type ConsoleObservationSession,
} from "./monitoring"

export {
  consoleObservationKinds,
  fetchModuleCatalog,
  reportConsoleObservation,
  type ConsoleObservationKind,
  type ConsoleObservationOutcome,
  type ConsoleObservationSession,
}

export type {
  ConsoleModuleAPIBinding,
  ConsoleModuleCatalog,
  ConsoleModuleNavigation,
  ConsoleModuleRoute,
  ConsoleSourceModule,
} from "./modules/contracts"

export const consoleProjectClient = {
  fetchModuleCatalog,
  reportObservation: reportConsoleObservation,
} as const
