import json
import os
import matplotlib.pyplot as plt

from statistics import mean

def _get_file_names():
    file_prefixes = ['baseline', 'throughput'] # , 'latency', 'both'
    file_names = {}

    for f in file_prefixes:
        file_names[f] = f'{f}-test-results.json'
    return file_names

def _get_files():
    files = _get_file_names()
    results = dict()
    qoe_metrics = ("QoE_TikTok", "QoE_Netflix", "QoE_Zoom")

    results_dir = os.path.dirname(os.path.abspath(__file__))
    for file_name, file_path in files.items():
        path = os.path.join(results_dir, file_path)
        with open(path, encoding="utf-8") as f:
            tests = json.load(f)["testResults"]

        results[file_name] = dict()
        for metric in qoe_metrics:
            results[file_name][metric] = mean(result[metric] for result in tests.values())

    return results

def _report_default_all_qoe_metrics(results):
    print(results['baseline'].items())

def _plot_all_zoom_qoe_metrics(results):
    algorithm = results.keys()
    zoom_qoe_metrics = [v['QoE_Zoom'] for v in results.values()]

    plt.bar(algorithm, zoom_qoe_metrics)

    plt.title("Average QoE (Zoom) over Algorithms")
    plt.xlabel("Algorithm Name")
    plt.ylabel("Average QoE (Zoom)")

    plt.tight_layout()
    plt.savefig("qoe_zoom_bar.pdf")
    plt.show()

def main():
    results = _get_files()

    _report_default_all_qoe_metrics(results)
    _plot_all_zoom_qoe_metrics(results)

if __name__ == '__main__':
    main()