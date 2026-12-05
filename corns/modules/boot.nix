# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃            Cargador de Botones            ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
{
    boot = {
        initrd.availableKernelModules = [
            "ata_piix"
            "uhci_hcd"
            "virtio_pci"
            "virtio_scsi"
            "sd_mod"
            "sr_mod"
        ];
        # Auto-expandir la partición raíz si el disco crece.
        growPartition = true;
        loader.grub.enable = true;
    };
    fileSystems."/".autoResize = true;
    system.stateVersion = "25.11";
}