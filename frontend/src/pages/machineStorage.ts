import type { Plan } from "./projectDelivery";
type Machine = NonNullable<Plan["Machines"]>[string];

export function storageNotice(m: Machine) {
  const level = m.DiskPressureLevel ?? 0;
  if (level >= 100) {
    if (m.DiskInodesFree === 0) return "文件数量已达上限，已锁定启动";
    if (m.DiskUsedBytes === m.VolumeBytes) return "磁盘空间已满，已锁定启动";
    return "可用空间尚未恢复，已锁定启动";
  }
  if (level >= 80) {
    const nearFileLimit =
      m.DiskInodesFree != null &&
      m.DiskInodesFree * 100 <=
        Math.floor(m.VolumeBytes / 4096) * (100 - level);
    return (nearFileLimit ? "文件数量" : "磁盘用量") + "已达到 " + level + "%";
  }
  return "";
}

export function storageSample(m: Machine) {
  if (m.DiskUsedBytes == null || !m.DiskMeasuredAtMS) return "";
  const time = new Date(m.DiskMeasuredAtMS).toLocaleString("zh-CN");
  return time + " 记录用量 " + (m.DiskUsedBytes / 2 ** 30).toFixed(2) + " GiB";
}
