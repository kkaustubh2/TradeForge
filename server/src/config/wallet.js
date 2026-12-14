import { createLedgerModel } from "../models/ledger.model.js";
import { createWalletModel } from "../models/wallet.model.js";
import { createLedgerRepository } from "../repositories/ledger.repository.js";
import { createWalletRepository } from "../repositories/wallet.repository.js";
import { createLedgerService } from "../services/ledger.service.js";
import { createReconciliationService } from "../services/reconciliation.service.js";
import { createWalletProvisioning } from "../services/wallet-provisioning.service.js";
import { createWalletService } from "../services/wallet.service.js";
import { createTransactionRunner } from "./transactions.js";

export function createWalletModule(connection, User, logger) {
    const Wallet = createWalletModel(connection);
    const Ledger = createLedgerModel(connection);
    const transact = createTransactionRunner(connection, logger);
    const wallets = createWalletRepository(Wallet);
    const ledger = createLedgerService(createLedgerRepository(Ledger));
    const dependencies = { wallets, ledger, transact };

    return {
        initialize: () => Promise.all([Wallet.init(), Ledger.init()]),
        provisioning: createWalletProvisioning({ ...dependencies, User }),
        service: createWalletService(dependencies),
        reconciliation: createReconciliationService(dependencies),
        transact,
        ledger,
        Wallet,
        Ledger,
    };
}
